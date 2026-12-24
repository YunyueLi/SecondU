#import <Cocoa/Cocoa.h>
#import <objc/runtime.h>
#include <node_api.h>
#include <algorithm>
#include <cmath>
#include <cstring>

// Protocols mirroring macOS 26 AppKit's NSGlassEffectView & NSGlassEffectContainerView
// so this addon compiles cleanly against macOS 13–15 SDKs while activating true
// native Tahoe Liquid Glass dynamically on macOS 26+.
@protocol SUGlassEffectViewLike <NSObject>
@property(nullable, strong) __kindof NSView *contentView;
@property CGFloat cornerRadius;
@property(nullable, copy) NSColor *tintColor;
@property NSInteger style;  // 0 = Regular, 1 = Clear
@end

@protocol SUGlassEffectContainerViewLike <NSObject>
@property(nullable, strong) __kindof NSView *contentView;
@property CGFloat spacing;
@end

@interface SURegionGlassHost : NSView
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSView<SUGlassEffectViewLike> *> *regions;
@property(nonatomic, strong) NSArray<NSDictionary *> *specs;
- (void)applySpecs:(NSArray<NSDictionary *> *)specs glassClass:(Class)glassClass;
- (void)relayoutRegions;
@end

@implementation SURegionGlassHost
- (instancetype)initWithFrame:(NSRect)frameRect {
  if ((self = [super initWithFrame:frameRect])) {
    _regions = [NSMutableDictionary new];
    _specs = @[];
    self.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  }
  return self;
}

- (BOOL)isFlipped {
  return YES;
}

- (void)setFrameSize:(NSSize)newSize {
  [super setFrameSize:newSize];
  [self relayoutRegions];
}

- (void)layout {
  [super layout];
  [self relayoutRegions];
}

static bool ParseHexColor(NSString *hex, NSColor **outColor) {
  if (!hex || ![hex isKindOfClass:[NSString class]]) return false;
  NSString *clean = [[hex stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]]
      stringByReplacingOccurrencesOfString:@"#"
                                withString:@""];
  if (clean.length != 6 && clean.length != 8) return false;
  unsigned long long value = 0;
  NSScanner *scanner = [NSScanner scannerWithString:clean];
  if (![scanner scanHexLongLong:&value] || !scanner.isAtEnd) return false;
  CGFloat r = 0, g = 0, b = 0, a = 1.0;
  if (clean.length == 6) {
    r = ((value >> 16) & 0xFF) / 255.0;
    g = ((value >> 8) & 0xFF) / 255.0;
    b = (value & 0xFF) / 255.0;
  } else {
    r = ((value >> 24) & 0xFF) / 255.0;
    g = ((value >> 16) & 0xFF) / 255.0;
    b = ((value >> 8) & 0xFF) / 255.0;
    a = (value & 0xFF) / 255.0;
  }
  *outColor = [NSColor colorWithSRGBRed:r green:g blue:b alpha:a];
  return true;
}

- (void)applySpecs:(NSArray<NSDictionary *> *)specs glassClass:(Class)glassClass {
  self.specs = specs ?: @[];
  NSMutableSet<NSString *> *activeIds = [NSMutableSet setWithCapacity:self.specs.count];
  for (NSDictionary *spec in self.specs) {
    NSString *regionId = spec[@"id"];
    if (!regionId.length) continue;
    [activeIds addObject:regionId];

    NSView<SUGlassEffectViewLike> *glass = self.regions[regionId];
    if (!glass) {
      glass = [[glassClass alloc] initWithFrame:NSZeroRect];
      self.regions[regionId] = glass;
      [self addSubview:glass];
    }
    if ([glass respondsToSelector:@selector(setCornerRadius:)]) {
      glass.cornerRadius = (CGFloat)[spec[@"cornerRadius"] doubleValue];
    }
    if ([glass respondsToSelector:@selector(setStyle:)]) {
      glass.style = [spec[@"style"] isEqualToString:@"clear"] ? 1 : 0;
    }
    if ([glass respondsToSelector:@selector(setTintColor:)]) {
      NSColor *tint = nil;
      if (ParseHexColor(spec[@"tintHex"], &tint)) {
        glass.tintColor = tint;
      } else {
        glass.tintColor = nil;
      }
    }
  }
  NSArray<NSString *> *existingIds = [self.regions.allKeys copy];
  for (NSString *regionId in existingIds) {
    if (![activeIds containsObject:regionId]) {
      NSView *stale = self.regions[regionId];
      [stale removeFromSuperview];
      [self.regions removeObjectForKey:regionId];
    }
  }
  [self relayoutRegions];
}

- (void)relayoutRegions {
  for (NSDictionary *spec in self.specs) {
    NSString *regionId = spec[@"id"];
    NSView<SUGlassEffectViewLike> *glass = self.regions[regionId];
    if (!glass) continue;
    CGFloat x = (CGFloat)[spec[@"x"] doubleValue];
    CGFloat y = (CGFloat)[spec[@"y"] doubleValue];
    CGFloat w = std::max<CGFloat>(0.0, (CGFloat)[spec[@"width"] doubleValue]);
    CGFloat h = std::max<CGFloat>(0.0, (CGFloat)[spec[@"height"] doubleValue]);
    NSRect target = NSMakeRect(x, y, w, h);
    if (!NSEqualRects(glass.frame, target)) {
      glass.frame = target;
    }
  }
}
@end

static char kSUGlassViewKey;
static char kSUGlassContainerKey;
static char kSUGlassRegionHostKey;

static bool EnsureMainThread(napi_env env) {
  if ([NSThread isMainThread]) return true;
  napi_throw_error(env, "ERR_SECOND_U_NATIVE_GLASS",
                   "Native glass operations must run on the Electron main thread.");
  return false;
}

static NSString *ReadOptionalStringProp(napi_env env, napi_value obj, const char *name) {
  bool has = false;
  if (napi_has_named_property(env, obj, name, &has) != napi_ok || !has) return nil;
  napi_value val;
  if (napi_get_named_property(env, obj, name, &val) != napi_ok) return nil;
  napi_valuetype type;
  if (napi_typeof(env, val, &type) != napi_ok || type != napi_string) return nil;
  size_t len = 0;
  if (napi_get_value_string_utf8(env, val, nullptr, 0, &len) != napi_ok || len > 128) return nil;
  char buf[129];
  if (napi_get_value_string_utf8(env, val, buf, sizeof(buf), &len) != napi_ok) return nil;
  return [NSString stringWithUTF8String:buf];
}

static bool ReadOptionalBoolProp(napi_env env, napi_value obj, const char *name, bool fallback) {
  bool has = false;
  if (napi_has_named_property(env, obj, name, &has) != napi_ok || !has) return fallback;
  napi_value val;
  if (napi_get_named_property(env, obj, name, &val) != napi_ok) return fallback;
  napi_valuetype type;
  if (napi_typeof(env, val, &type) != napi_ok || type != napi_boolean) return fallback;
  bool result = fallback;
  napi_get_value_bool(env, val, &result);
  return result;
}

static double ReadOptionalDoubleProp(napi_env env, napi_value obj, const char *name,
                                     double fallback) {
  bool has = false;
  if (napi_has_named_property(env, obj, name, &has) != napi_ok || !has) return fallback;
  napi_value val;
  if (napi_get_named_property(env, obj, name, &val) != napi_ok) return fallback;
  napi_valuetype type;
  if (napi_typeof(env, val, &type) != napi_ok || type != napi_number) return fallback;
  double result = fallback;
  napi_get_value_double(env, val, &result);
  return std::isfinite(result) ? result : fallback;
}

static NSWindow *WindowFromHandleBuffer(napi_env env, napi_value value) {
  bool isBuffer = false;
  if (napi_is_buffer(env, value, &isBuffer) != napi_ok || !isBuffer) {
    napi_throw_type_error(env, "ERR_SECOND_U_NATIVE_GLASS",
                          "Expected a Buffer from BrowserWindow.getNativeWindowHandle().");
    return nil;
  }
  void *raw = nullptr;
  size_t length = 0;
  if (napi_get_buffer_info(env, value, &raw, &length) != napi_ok || !raw ||
      length != sizeof(void *)) {
    napi_throw_type_error(env, "ERR_SECOND_U_NATIVE_GLASS", "Invalid native window handle buffer.");
    return nil;
  }
  void *ptr = nullptr;
  std::memcpy(&ptr, raw, sizeof(void *));
  if (!ptr) return nil;
  id candidate = (__bridge id)ptr;
  if ([candidate isKindOfClass:[NSView class]]) return [(NSView *)candidate window];
  if ([candidate isKindOfClass:[NSWindow class]]) return (NSWindow *)candidate;
  return nil;
}

static Class NativeGlassClass() {
  NSOperatingSystemVersion os = NSProcessInfo.processInfo.operatingSystemVersion;
  if (os.majorVersion < 26) return Nil;
  Class cls = NSClassFromString(@"NSGlassEffectView");
  if (!cls || ![cls isSubclassOfClass:[NSView class]]) return Nil;
  return cls;
}

static Class NativeGlassContainerClass() {
  NSOperatingSystemVersion os = NSProcessInfo.processInfo.operatingSystemVersion;
  if (os.majorVersion < 26) return Nil;
  Class cls = NSClassFromString(@"NSGlassEffectContainerView");
  if (!cls || ![cls isSubclassOfClass:[NSView class]]) return Nil;
  return cls;
}

static void SetBoolProp(napi_env env, napi_value obj, const char *key, bool value) {
  napi_value v;
  napi_get_boolean(env, value, &v);
  napi_set_named_property(env, obj, key, v);
}

static void SetNumberProp(napi_env env, napi_value obj, const char *key, double value) {
  napi_value v;
  napi_create_double(env, value, &v);
  napi_set_named_property(env, obj, key, v);
}

static void ClearRegionGlass(NSWindow *window) {
  NSView *container = objc_getAssociatedObject(window, &kSUGlassContainerKey);
  if (container) {
    [container removeFromSuperview];
    objc_setAssociatedObject(window, &kSUGlassContainerKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  }
  SURegionGlassHost *host = objc_getAssociatedObject(window, &kSUGlassRegionHostKey);
  if (host) {
    [host removeFromSuperview];
    objc_setAssociatedObject(window, &kSUGlassRegionHostKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  }
}

static void EnsureGlassZOrder(NSWindow *window) {
  NSView *contentView = window.contentView;
  if (!contentView) return;
  NSView *base = objc_getAssociatedObject(window, &kSUGlassViewKey);
  NSView *container = objc_getAssociatedObject(window, &kSUGlassContainerKey);
  NSView *regionLayer = container ?: objc_getAssociatedObject(window, &kSUGlassRegionHostKey);

  // Order from bottom to top: base glass -> container (rounded glass islands) -> Electron WebContentsView
  if (regionLayer) {
    if (regionLayer.superview != contentView) {
      [regionLayer removeFromSuperview];
      [contentView addSubview:regionLayer positioned:NSWindowBelow relativeTo:nil];
    }
  }
  if (base) {
    if (base.superview != contentView || contentView.subviews.firstObject != base) {
      [base removeFromSuperview];
      [contentView addSubview:base positioned:NSWindowBelow relativeTo:nil];
    }
    if (regionLayer && regionLayer.superview == contentView) {
      [regionLayer removeFromSuperview];
      [contentView addSubview:regionLayer positioned:NSWindowAbove relativeTo:base];
    }
  }
}

static napi_value IsSupported(napi_env env, napi_callback_info) {
  if (!EnsureMainThread(env)) return nullptr;
  NSOperatingSystemVersion os = NSProcessInfo.processInfo.operatingSystemVersion;
  bool supported = NativeGlassClass() != Nil;
  bool containerSupported = NativeGlassContainerClass() != Nil;
  bool reduceTransparency =
      [NSWorkspace sharedWorkspace].accessibilityDisplayShouldReduceTransparency;
  napi_value result;
  napi_create_object(env, &result);
  SetBoolProp(env, result, "supported", supported);
  SetBoolProp(env, result, "containerSupported", containerSupported);
  SetNumberProp(env, result, "osMajorVersion", (double)os.majorVersion);
  SetNumberProp(env, result, "osMinorVersion", (double)os.minorVersion);
  SetBoolProp(env, result, "reduceTransparency", reduceTransparency);
  return result;
}

static void ApplyWindowAppearance(NSWindow *window, NSString *theme) {
  if ([theme isEqualToString:@"dark"]) {
    window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
  } else if ([theme isEqualToString:@"light"]) {
    window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameAqua];
  } else if ([theme isEqualToString:@"system"]) {
    window.appearance = nil;
  }
}

static napi_value SetWindowGlass(napi_env env, napi_callback_info info) {
  if (!EnsureMainThread(env)) return nullptr;
  size_t argc = 2;
  napi_value args[2];
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  if (argc < 1) {
    napi_throw_type_error(env, "ERR_SECOND_U_NATIVE_GLASS",
                          "setWindowGlass requires a native window handle buffer.");
    return nullptr;
  }

  NSWindow *window = WindowFromHandleBuffer(env, args[0]);
  if (!window || !window.contentView) {
    napi_value result;
    napi_create_object(env, &result);
    SetBoolProp(env, result, "applied", false);
    SetBoolProp(env, result, "active", false);
    return result;
  }

  bool enabled = true;
  bool isPopover = false;
  double cornerRadius = 0.0;
  NSString *styleStr = @"regular";
  NSString *themeStr = nil;
  NSString *tintHex = nil;
  NSString *fallbackHex = nil;

  if (argc >= 2) {
    napi_valuetype optType;
    if (napi_typeof(env, args[1], &optType) == napi_ok && optType == napi_object) {
      enabled = ReadOptionalBoolProp(env, args[1], "enabled", true);
      isPopover = ReadOptionalBoolProp(env, args[1], "isPopover", false);
      cornerRadius = std::max(0.0, ReadOptionalDoubleProp(env, args[1], "cornerRadius", 0.0));
      NSString *s = ReadOptionalStringProp(env, args[1], "style");
      if (s) styleStr = s;
      themeStr = ReadOptionalStringProp(env, args[1], "theme");
      tintHex = ReadOptionalStringProp(env, args[1], "tintHex");
      fallbackHex = ReadOptionalStringProp(env, args[1], "fallbackBackgroundHex");
    }
  }

  if (themeStr) ApplyWindowAppearance(window, themeStr);

  Class glassClass = NativeGlassClass();
  NSView *contentView = window.contentView;
  NSView<SUGlassEffectViewLike> *existing = objc_getAssociatedObject(window, &kSUGlassViewKey);
  bool reduceTransparency =
      [NSWorkspace sharedWorkspace].accessibilityDisplayShouldReduceTransparency;

  napi_value result;
  napi_create_object(env, &result);

  if (!enabled || !glassClass) {
    if (existing) {
      [existing removeFromSuperview];
      objc_setAssociatedObject(window, &kSUGlassViewKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    }
    ClearRegionGlass(window);
    if (!isPopover) {
      NSColor *fallbackColor = nil;
      if (!ParseHexColor(fallbackHex, &fallbackColor)) {
        fallbackColor = [NSColor windowBackgroundColor];
      }
      window.opaque = YES;
      window.backgroundColor = fallbackColor;
      [window invalidateShadow];
    }
    SetBoolProp(env, result, "applied", true);
    SetBoolProp(env, result, "active", false);
    SetBoolProp(env, result, "reduceTransparency", reduceTransparency);
    return result;
  }

  NSView<SUGlassEffectViewLike> *glass = existing;
  if (!glass) {
    glass = [[glassClass alloc] initWithFrame:contentView.bounds];
    glass.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    objc_setAssociatedObject(window, &kSUGlassViewKey, glass, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  }

  glass.frame = contentView.bounds;
  if ([glass respondsToSelector:@selector(setCornerRadius:)]) {
    glass.cornerRadius = (CGFloat)cornerRadius;
  }
  if ([glass respondsToSelector:@selector(setStyle:)]) {
    glass.style = [styleStr isEqualToString:@"clear"] ? 1 : 0;
  }
  if ([glass respondsToSelector:@selector(setTintColor:)]) {
    NSColor *tintColor = nil;
    if (ParseHexColor(tintHex, &tintColor)) {
      glass.tintColor = tintColor;
    } else {
      glass.tintColor = nil;
    }
  }

  EnsureGlassZOrder(window);

  window.opaque = NO;
  window.backgroundColor = [NSColor clearColor];
  window.titlebarAppearsTransparent = YES;
  window.hasShadow = YES;
  [window invalidateShadow];

  SetBoolProp(env, result, "applied", true);
  SetBoolProp(env, result, "active", true);
  SetBoolProp(env, result, "reduceTransparency", reduceTransparency);
  return result;
}

static napi_value SetGlassRegions(napi_env env, napi_callback_info info) {
  if (!EnsureMainThread(env)) return nullptr;
  size_t argc = 3;
  napi_value args[3];
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  if (argc < 2) {
    napi_throw_type_error(env, "ERR_SECOND_U_NATIVE_GLASS",
                          "setGlassRegions requires a window handle buffer and a regions array.");
    return nullptr;
  }

  NSWindow *window = WindowFromHandleBuffer(env, args[0]);
  Class glassClass = NativeGlassClass();
  napi_value result;
  napi_create_object(env, &result);
  if (!window || !window.contentView || !glassClass) {
    SetBoolProp(env, result, "applied", false);
    SetNumberProp(env, result, "count", 0);
    return result;
  }

  bool isArray = false;
  if (napi_is_array(env, args[1], &isArray) != napi_ok || !isArray) {
    napi_throw_type_error(env, "ERR_SECOND_U_NATIVE_GLASS", "regions must be an array.");
    return nullptr;
  }

  double spacing = 12.0;
  if (argc >= 3) {
    napi_valuetype optType;
    if (napi_typeof(env, args[2], &optType) == napi_ok && optType == napi_object) {
      spacing = std::max(0.0, ReadOptionalDoubleProp(env, args[2], "spacing", 12.0));
    }
  }

  uint32_t len = 0;
  napi_get_array_length(env, args[1], &len);
  uint32_t capped = std::min<uint32_t>(len, 12);

  NSMutableArray<NSDictionary *> *specs = [NSMutableArray arrayWithCapacity:capped];
  for (uint32_t i = 0; i < capped; i++) {
    napi_value item;
    if (napi_get_element(env, args[1], i, &item) != napi_ok) continue;
    napi_valuetype itemType;
    if (napi_typeof(env, item, &itemType) != napi_ok || itemType != napi_object) continue;
    NSString *regionId = ReadOptionalStringProp(env, item, "id");
    if (!regionId.length) continue;
    double x = ReadOptionalDoubleProp(env, item, "x", 0.0);
    double y = ReadOptionalDoubleProp(env, item, "y", 0.0);
    double w = ReadOptionalDoubleProp(env, item, "width", 0.0);
    double h = ReadOptionalDoubleProp(env, item, "height", 0.0);
    if (w < 4.0 || h < 4.0) continue;
    double cornerRadius = std::max(0.0, ReadOptionalDoubleProp(env, item, "cornerRadius", 18.0));
    NSString *style = ReadOptionalStringProp(env, item, "style") ?: @"regular";
    NSString *tintHex = ReadOptionalStringProp(env, item, "tintHex");
    NSMutableDictionary *entry = [@{
      @"id": regionId,
      @"x": @(x),
      @"y": @(y),
      @"width": @(w),
      @"height": @(h),
      @"cornerRadius": @(cornerRadius),
      @"style": style,
    } mutableCopy];
    if (tintHex) entry[@"tintHex"] = tintHex;
    [specs addObject:entry];
  }

  if (specs.count == 0) {
    ClearRegionGlass(window);
    SetBoolProp(env, result, "applied", true);
    SetNumberProp(env, result, "count", 0);
    return result;
  }

  NSView *contentView = window.contentView;
  SURegionGlassHost *host = objc_getAssociatedObject(window, &kSUGlassRegionHostKey);
  if (!host) {
    host = [[SURegionGlassHost alloc] initWithFrame:contentView.bounds];
    objc_setAssociatedObject(window, &kSUGlassRegionHostKey, host, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  }
  host.frame = contentView.bounds;

  Class containerClass = NativeGlassContainerClass();
  if (containerClass) {
    NSView<SUGlassEffectContainerViewLike> *container =
        objc_getAssociatedObject(window, &kSUGlassContainerKey);
    if (!container) {
      container = [[containerClass alloc] initWithFrame:contentView.bounds];
      container.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
      objc_setAssociatedObject(window, &kSUGlassContainerKey, container,
                               OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    }
    container.frame = contentView.bounds;
    if ([container respondsToSelector:@selector(setSpacing:)]) {
      container.spacing = (CGFloat)spacing;
    }
    if (container.contentView != host) {
      container.contentView = host;
    }
  }

  [host applySpecs:specs glassClass:glassClass];
  EnsureGlassZOrder(window);

  SetBoolProp(env, result, "applied", true);
  SetNumberProp(env, result, "count", (double)specs.count);
  return result;
}

static napi_value RemoveWindowGlass(napi_env env, napi_callback_info info) {
  if (!EnsureMainThread(env)) return nullptr;
  size_t argc = 1;
  napi_value args[1];
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  if (argc < 1) return nullptr;
  NSWindow *window = WindowFromHandleBuffer(env, args[0]);
  if (window) {
    NSView *existing = objc_getAssociatedObject(window, &kSUGlassViewKey);
    if (existing) {
      [existing removeFromSuperview];
      objc_setAssociatedObject(window, &kSUGlassViewKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    }
    ClearRegionGlass(window);
  }
  napi_value ok;
  napi_get_boolean(env, true, &ok);
  return ok;
}

static napi_value Init(napi_env env, napi_value exports) {
  if (!EnsureMainThread(env)) return nullptr;
  napi_property_descriptor api[] = {
      {"isSupported", nullptr, IsSupported, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"setWindowGlass", nullptr, SetWindowGlass, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"setGlassRegions", nullptr, SetGlassRegions, nullptr, nullptr, nullptr, napi_default,
       nullptr},
      {"removeWindowGlass", nullptr, RemoveWindowGlass, nullptr, nullptr, nullptr, napi_default,
       nullptr},
  };
  napi_define_properties(env, exports, sizeof(api) / sizeof(api[0]), api);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
