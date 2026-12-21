/** Decorative macOS window chrome; interaction belongs to the live workspace. */
export default function PreviewChrome() {
  return (
    <div className="preview-window-chrome" aria-hidden="true">
      <span className="site-window-dots">
        <i />
        <i />
        <i />
      </span>
      <span>SecondU</span>
      <span className="preview-window-spacer" />
    </div>
  );
}
