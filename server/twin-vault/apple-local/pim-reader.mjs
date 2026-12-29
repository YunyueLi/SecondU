import {
  appleTimeToIso,
  appleTimeToUnix,
  findAddressBookDbs,
  hasTable,
  safeAll,
  safeCount,
  unixToYmd,
  withReadOnlyDb,
} from './sqlite-ro.mjs';
import { stripAppleLabel } from './ontology.mjs';

function buildContactName(row) {
  const full = String(row.ZNAME || '').trim();
  const first = String(row.ZFIRSTNAME || '').trim();
  const middle = String(row.ZMIDDLENAME || '').trim();
  const last = String(row.ZLASTNAME || '').trim();
  if (full) return full;
  // Detect CJK family+given ordering cleanly
  const isCjk = /[\u4e00-\u9fff]/.test(`${first}${last}`);
  if (isCjk && last && first) return `${last}${first}`;
  const joined = [first, middle, last].filter(Boolean).join(' ').trim();
  if (joined) return joined;
  return String(row.ZNICKNAME || row.ZORGANIZATION || '').trim();
}

/**
 * Reads Apple Contacts (AddressBook-v22.abcddb) and Calendar (Calendar.sqlitedb)
 * strictly read-only.
 */
export function readApplePim(paths, ledger = null) {
  const contacts = [];
  const calendarEvents = [];
  const reminders = [];
  const coCalendarPairs = new Map();
  const addressesHarvest = [];
  const emailsHarvest = new Set();
  const phonesHarvest = new Set();
  let contactsRowTotal = 0;
  let calendarItemTotal = 0;

  // 1. AddressBook (Contacts)
  const abDbs = findAddressBookDbs(paths.addressBookDir);
  for (const abPath of abDbs) {
    withReadOnlyDb(
      abPath,
      db => {
        if (!hasTable(db, 'ZABCDRECORD')) return;
        const rows = safeAll(
          db,
          `SELECT Z_PK, ZUNIQUEID, ZNAME, ZFIRSTNAME, ZMIDDLENAME, ZLASTNAME, ZNICKNAME,
                  ZORGANIZATION, ZJOBTITLE, ZBIRTHDAY
           FROM ZABCDRECORD`,
          [],
          { ledger, storeLabel: 'sources/AddressBook' },
        );
        contactsRowTotal += rows.length;

        const phonesByOwner = new Map();
        if (hasTable(db, 'ZABCDPHONENUMBER')) {
          for (const p of safeAll(
            db,
            `SELECT ZOWNER, ZFULLNUMBER FROM ZABCDPHONENUMBER WHERE ZFULLNUMBER IS NOT NULL`,
            [],
            { ledger, storeLabel: 'sources/AddressBook' },
          )) {
            const num = String(p.ZFULLNUMBER).trim();
            if (!num) continue;
            phonesHarvest.add(num);
            if (!phonesByOwner.has(p.ZOWNER)) phonesByOwner.set(p.ZOWNER, []);
            phonesByOwner.get(p.ZOWNER).push(num);
          }
        }

        const emailsByOwner = new Map();
        if (hasTable(db, 'ZABCDEMAILADDRESS')) {
          for (const e of safeAll(
            db,
            `SELECT ZOWNER, ZADDRESS FROM ZABCDEMAILADDRESS WHERE ZADDRESS IS NOT NULL`,
            [],
            { ledger, storeLabel: 'sources/AddressBook' },
          )) {
            const mail = String(e.ZADDRESS).trim().toLowerCase();
            if (!mail) continue;
            emailsHarvest.add(mail);
            if (!emailsByOwner.has(e.ZOWNER)) emailsByOwner.set(e.ZOWNER, []);
            emailsByOwner.get(e.ZOWNER).push(mail);
          }
        }

        const notesByOwner = new Map();
        if (hasTable(db, 'ZABCDNOTE')) {
          for (const n of safeAll(
            db,
            `SELECT ZCONTACT, ZTEXT FROM ZABCDNOTE WHERE ZTEXT IS NOT NULL AND ZTEXT <> ''`,
            [],
            { ledger, storeLabel: 'sources/AddressBook' },
          )) {
            notesByOwner.set(n.ZCONTACT, String(n.ZTEXT).trim());
          }
        }

        const relationsByOwner = new Map();
        if (hasTable(db, 'ZABCDRELATEDNAME')) {
          for (const r of safeAll(
            db,
            `SELECT ZOWNER, ZLABEL, ZNAME FROM ZABCDRELATEDNAME WHERE ZNAME IS NOT NULL`,
            [],
            { ledger, storeLabel: 'sources/AddressBook' },
          )) {
            const rel = stripAppleLabel(r.ZLABEL);
            if (!relationsByOwner.has(r.ZOWNER)) relationsByOwner.set(r.ZOWNER, []);
            relationsByOwner.get(r.ZOWNER).push({ label: rel, name: String(r.ZNAME).trim() });
          }
        }

        if (hasTable(db, 'ZABCDPOSTALADDRESS')) {
          for (const a of safeAll(
            db,
            `SELECT ZSTREET, ZCITY FROM ZABCDPOSTALADDRESS WHERE ZSTREET IS NOT NULL`,
            [],
            { ledger, storeLabel: 'sources/AddressBook' },
          )) {
            const street = String(a.ZSTREET || '').trim();
            if (street) addressesHarvest.push(street);
          }
        }

        for (const r of rows) {
          const name = buildContactName(r);
          const phones = phonesByOwner.get(r.Z_PK) || [];
          const emails = emailsByOwner.get(r.Z_PK) || [];
          if (!name && phones.length === 0 && emails.length === 0) continue;

          const aliases = [];
          const nick = String(r.ZNICKNAME || '').trim();
          if (nick && nick !== name) aliases.push(nick);

          contacts.push({
            contactId: String(r.ZUNIQUEID || `ab-${r.Z_PK}`),
            name: name || emails[0] || phones[0],
            aliases,
            organization: String(r.ZORGANIZATION || '').trim(),
            jobTitle: String(r.ZJOBTITLE || '').trim(),
            birthday: appleTimeToIso(r.ZBIRTHDAY)?.slice(0, 10),
            phones,
            emails,
            note: notesByOwner.get(r.Z_PK) || '',
            relatedNames: relationsByOwner.get(r.Z_PK) || [],
          });
        }
      },
      { ledger, storeLabel: 'sources/AddressBook' },
    );
  }

  // 2. Calendar.sqlitedb (events, attendees, reminders/todos)
  withReadOnlyDb(
    paths.calendarDb,
    db => {
      if (!hasTable(db, 'CalendarItem')) return;
      calendarItemTotal = safeCount(db, 'CalendarItem');

      const calendarsById = new Map();
      if (hasTable(db, 'Calendar')) {
        for (const c of safeAll(db, 'SELECT ROWID, title FROM Calendar', [], {
          ledger,
          storeLabel: 'sources/Calendar.sqlitedb',
        })) {
          calendarsById.set(c.ROWID, String(c.title || 'Calendar'));
        }
      }

      const locationsById = new Map();
      if (hasTable(db, 'Location')) {
        for (const l of safeAll(db, 'SELECT ROWID, title, address FROM Location', [], {
          ledger,
          storeLabel: 'sources/Calendar.sqlitedb',
        })) {
          const text = String(l.title || l.address || '').trim();
          if (text) {
            locationsById.set(l.ROWID, text);
            if (l.address) addressesHarvest.push(String(l.address).trim());
          }
        }
      }

      const participantsByItem = new Map();
      if (hasTable(db, 'Participant')) {
        for (const p of safeAll(
          db,
          `SELECT owner_id, email, phone_number, is_self FROM Participant WHERE owner_id IS NOT NULL`,
          [],
          { ledger, storeLabel: 'sources/Calendar.sqlitedb' },
        )) {
          if (p.is_self) continue;
          const handle = String(p.email || p.phone_number || '').trim();
          if (!handle) continue;
          if (handle.includes('@')) emailsHarvest.add(handle.toLowerCase());
          else phonesHarvest.add(handle);
          if (!participantsByItem.has(p.owner_id)) participantsByItem.set(p.owner_id, []);
          participantsByItem.get(p.owner_id).push(handle);
        }
      }

      const items = safeAll(
        db,
        `SELECT ROWID, summary, description, start_date, end_date, all_day,
                calendar_id, location_id, entity_type, due_date, completion_date
         FROM CalendarItem
         WHERE summary IS NOT NULL AND summary <> ''
         ORDER BY COALESCE(start_date, due_date) DESC
         LIMIT 2500`,
        [],
        { ledger, storeLabel: 'sources/Calendar.sqlitedb' },
      );

      let reminderLine = 1;
      for (const item of items) {
        const title = String(item.summary || '').trim();
        const calName = calendarsById.get(item.calendar_id) || 'Calendar';

        // entity_type === 1 -> Apple Reminder / Task
        if (Number(item.entity_type) === 1) {
          reminders.push({
            id: `cal-todo-${item.ROWID}`,
            title,
            group: calName,
            status: item.completion_date ? 'done' : 'open',
            note: item.description ? String(item.description).slice(0, 180) : undefined,
            line: reminderLine++,
          });
          continue;
        }

        const startUnix = appleTimeToUnix(item.start_date);
        if (!startUnix) continue;
        const endUnix = appleTimeToUnix(item.end_date);
        const date = unixToYmd(startUnix);
        const startIso = new Date(startUnix * 1000).toISOString();
        const endIso = endUnix ? new Date(endUnix * 1000).toISOString() : undefined;
        const attendees = [...new Set(participantsByItem.get(item.ROWID) || [])];

        calendarEvents.push({
          id: `cal-ev-${item.ROWID}`,
          date,
          title,
          startTime: item.all_day ? undefined : startIso.slice(11, 16),
          endTime: item.all_day || !endIso ? undefined : endIso.slice(11, 16),
          allDay: Boolean(item.all_day),
          calendarName: calName,
          location: locationsById.get(item.location_id) || undefined,
          attendees,
        });

        // Build calendar co-attendance pairs
        if (attendees.length >= 2 && attendees.length <= 16) {
          for (let i = 0; i < attendees.length; i += 1) {
            for (let j = i + 1; j < attendees.length; j += 1) {
              const a = attendees[i].toLowerCase();
              const b = attendees[j].toLowerCase();
              const key = a < b ? `${a}|${b}` : `${b}|${a}`;
              coCalendarPairs.set(key, (coCalendarPairs.get(key) || 0) + 1);
            }
          }
        }
      }
    },
    { ledger, storeLabel: 'sources/Calendar.sqlitedb' },
  );

  return {
    contacts,
    calendarEvents,
    reminders,
    coCalendarPairs,
    counts: {
      addressBookDbs: abDbs.length,
      contactsTotal: contactsRowTotal,
      calendarItemsTotal: calendarItemTotal,
    },
    harvest: {
      addresses: addressesHarvest,
      emails: [...emailsHarvest],
      phones: [...phonesHarvest],
    },
  };
}
