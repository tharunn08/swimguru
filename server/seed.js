// Demo data so the app is usable on first start. Run `npm run seed` to reset.
const { all, get, run, tx } = require('./db');
const { hashPassword } = require('./core');

function seed({ reset = false } = {}) {
  if (reset) {
    for (const t of ['result_log', 'dq_reports', 'relay_legs', 'lane_assignments', 'entries', 'events', 'age_groups', 'competitions', 'progress', 'swimmers', 'sessions', 'users', 'teams', 'certificate_templates'])
      run(`DELETE FROM ${t}`);
  }
  tx(() => {
    const team = (name, code) => Number(run('INSERT INTO teams (name, code) VALUES (?,?)', name, code).lastInsertRowid);
    const sharks = team('Blue Sharks SC', 'BSC');
    const dolphins = team('Dolphins Aquatics', 'DOL');
    const orcas = team('Orca Swim Club', 'ORC');
    const user = (name, email, role, teamId = null) =>
      Number(run('INSERT INTO users (name, email, password_hash, role, team_id) VALUES (?,?,?,?,?)',
        name, email, hashPassword('password'), role, teamId).lastInsertRowid);
    user('Meet Manager', 'admin@swimmeet.local', 'admin');
    const coach1 = user('Priya Menon', 'coach@swimmeet.local', 'coach', sharks);
    const coach2 = user('Daniel Joseph', 'coach2@swimmeet.local', 'coach', dolphins);
    user('Results Operator', 'operator@swimmeet.local', 'operator');
    user('Meet Referee', 'referee@swimmeet.local', 'referee');
    user('Clerk of Course', 'clerk@swimmeet.local', 'clerk');
    user('Stroke Judge', 'judge@swimmeet.local', 'judge');
    const timers = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => user(`Lane ${n} Timekeeper`, n === 4 ? 'timer@swimmeet.local' : `timer${n}@swimmeet.local`, 'timekeeper'));
    const parent = user('Parent Anita', 'parent@swimmeet.local', 'parent', sharks);
    const swimUser = user('Arjun Rao', 'swimmer@swimmeet.local', 'swimmer', sharks);

    const first = { M: ['Arjun', 'Rohan', 'Kabir', 'Leo', 'Sam', 'Ethan', 'Vikram', 'Noah', 'Aditya', 'Liam'],
      F: ['Meera', 'Ananya', 'Zoe', 'Ishita', 'Mia', 'Sara', 'Diya', 'Emma', 'Riya', 'Ava'] };
    const last = ['Rao', 'Sharma', 'Patel', 'Iyer', 'Menon', 'Khan', 'Das', 'Nair', 'Shah', 'Reddy'];
    const teams = [[sharks, coach1], [dolphins, coach2], [orcas, null]];
    let i = 0;
    const swimmers = [];
    for (const [t, c] of teams) {
      for (const g of ['M', 'F']) {
        for (let k = 0; k < 5; k++, i++) {
          const year = 2010 + (i % 8);
          const dob = `${year}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`;
          const isArjun = t === sharks && g === 'M' && k === 0;
          const id = Number(run(`INSERT INTO swimmers (first_name, last_name, dob, gender, team_id, coach_id, user_id, parent_user_id, status)
                                 VALUES (?,?,?,?,?,?,?,?, 'active')`,
            first[g][(k + i) % 10], last[(i * 3) % 10], isArjun ? '2013-05-14' : dob, g, t, c,
            isArjun ? swimUser : null, isArjun || (t === sharks && g === 'F' && k === 0) ? parent : null).lastInsertRowid);
          swimmers.push(id);
        }
      }
    }
    // A pending self-registration to show the approval flow.
    run(`INSERT INTO swimmers (first_name, last_name, dob, gender, team_id, status) VALUES ('Tara','Joshi','2014-08-02','F',?, 'pending')`, sharks);

    const arjun = get('SELECT id FROM swimmers WHERE user_id = ?', swimUser).id;
    [['2026-10-04', 'Freestyle', 50, 36120, 3, 'Good streamline off the wall; work on breathing pattern.'],
      ['2026-11-01', 'Freestyle', 50, 35010, 4, 'Faster turns. Keep the kick going in the last 10m.'],
      ['2026-12-06', 'Freestyle', 50, 34280, 4, 'New PB in training!'],
      ['2026-11-15', 'Backstroke', 50, 41950, 3, 'Head position improving.']]
      .forEach(([d, s, dist, ms, rt, n]) => run(`INSERT INTO progress (swimmer_id, coach_id, date, stroke, distance, time_ms, rating, notes)
                                                VALUES (?,?,?,?,?,?,?,?)`, arjun, coach1, d, s, dist, ms, rt, n));

    const comp = Number(run(`INSERT INTO competitions (name, type, venue, start_date, end_date, pool_length, pool_unit, pool_width, pool_depth, lanes,
                               age_ref_date, status, entry_open, entry_close, rules, points)
                             VALUES ('Winter Invitational 2026','invitation','City Aquatic Centre','2026-12-27','2026-12-28',25,'m',21,2,8,
                               '2026-12-27','entries_open','2026-12-01','2026-12-24',?,?)`,
      JSON.stringify({ max_events_per_swimmer: 3, max_events_per_day: 2, enforce_age_group: true, enforce_gender: true, allow_self_entry: true }),
      JSON.stringify({ individual: [9, 7, 6, 5, 4, 3, 2, 1], relay: [18, 14, 12, 10, 8, 6, 4, 2] })).lastInsertRowid);
    const ag = {};
    [['10 & Under', 0, 10], ['11-12', 11, 12], ['13-14', 13, 14], ['15 & Over', 15, 99]]
      .forEach(([n, a, z]) => { ag[n] = Number(run('INSERT INTO age_groups (competition_id, name, min_age, max_age) VALUES (?,?,?,?)', comp, n, a, z).lastInsertRowid); });
    let num = 0;
    const evs = [];
    for (const [dist, stroke, day] of [[50, 'Freestyle', 1], [50, 'Backstroke', 1], [100, 'Freestyle', 2], [50, 'Breaststroke', 2]]) {
      for (const g of Object.values(ag)) for (const sex of ['F', 'M']) {
        evs.push(Number(run(`INSERT INTO events (competition_id, number, distance, stroke, gender, age_group_id, session_day) VALUES (?,?,?,?,?,?,?)`,
          comp, ++num, dist, stroke, sex, g, day).lastInsertRowid));
      }
    }
    run(`INSERT INTO events (competition_id, number, distance, stroke, gender, age_group_id, is_relay, session_day) VALUES (?,?,100,'Freestyle Relay','X',NULL,1,2)`, comp, ++num);
    timers.forEach((uid, i) => run('INSERT INTO lane_assignments (competition_id, user_id, lane) VALUES (?,?,?)', comp, uid, i + 1));

    // Enter swimmers into eligible 50 free / 50 back events with seed times.
    const { entryProblem } = require('./modules/entries');
    const { loadComp } = require('./modules/competitions');
    const c = loadComp(comp);
    const admin = { role: 'admin' };
    for (const sid of swimmers) {
      const s = get('SELECT * FROM swimmers WHERE id = ?', sid);
      for (const e of all('SELECT * FROM events WHERE competition_id = ? AND is_relay = 0 AND session_day = 1', comp)) {
        const seed = (e.stroke === 'Freestyle' ? 30000 : 36000) + Math.round(Math.random() * 12000);
        if (!entryProblem(c, e, s, seed, admin)) {
          run('INSERT INTO entries (event_id, swimmer_id, team_id, seed_time_ms) VALUES (?,?,?,?)', e.id, sid, s.team_id, seed);
        }
      }
    }
    const designs = [
      ['Classic Blue', { layout: 'classic' }],
      ['Gold Medal', { layout: 'gold', title: 'Gold Standard Award', primary: '#7a4b00', accent: '#d4a017', background: '#fffaf0' }],
      ['Ocean Wave', { layout: 'wave', title: 'Certificate of Excellence', primary: '#035e7b', accent: '#2ec4b6', background: '#f4fbfd', font: 'sans' }],
      ['Modern Bold', { layout: 'modern', title: 'Winner', subtitle: 'Congratulations', primary: '#1b1f3b', accent: '#ff6b35', font: 'sans' }],
      ['Champion Ribbon', { layout: 'ribbon', title: 'Champion Certificate', primary: '#8b1e3f', accent: '#f2b705', background: '#fffdf7' }],
      ['Simple & Clean', { layout: 'minimal', title: 'Certificate', primary: '#222222', accent: '#0b84a5', font: 'sans', show_medal: false }],
      ['Pre-printed stock (A4)', { layout: 'preprinted', winner_choice: false }],
    ];
    const { DEFAULT_DESIGN } = require('./modules/certificates');
    designs.forEach(([n, d]) => run('INSERT INTO certificate_templates (name, design) VALUES (?,?)', n, JSON.stringify({ ...DEFAULT_DESIGN, ...d })));
  });
  console.log('Demo data loaded. All demo accounts use the password "password".');
}

if (require.main === module) seed({ reset: true });
module.exports = { seed };
