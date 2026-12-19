// Demo and showcase data.
//  - seed({ logins: true })  : local trial — everything below plus demo logins (password "password"). `npm run seed` resets to this.
//  - seedShowcase()          : a new live site — demo academies, store catalogue and meets, with NO demo logins.
//    Each part runs once, only into an empty table (settings.seeded_*). Delete or edit the demo records from the portals; replace the stand-in photos.
const { all, get, run, tx } = require('./db');
const { hashPassword, slugify } = require('./core');

const TABLES = ['audit_log', 'payments', 'returns', 'order_events', 'order_items', 'orders', 'product_variants', 'products', 'product_categories',
  'enquiries', 'attendance', 'memberships', 'batches', 'programs', 'branches', 'result_log', 'dq_reports', 'relay_legs', 'lane_assignments', 'entries',
  'events', 'age_groups', 'competitions', 'progress', 'swimmers', 'sessions', 'users', 'organizations', 'teams', 'certificate_templates', 'settings'];

// Deterministic pseudo-random numbers so demo data looks the same on every run.
let rnd = 7;
const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);

function seedMeets({ logins }) {
  const team = (name, code, city) => Number(run(`INSERT INTO teams (name, code, city, status) VALUES (?,?,?, 'active')`, name, code, city).lastInsertRowid);
  const sharks = team('Blue Sharks SC', 'BSC', 'Bengaluru');
  const dolphins = team('Dolphins Aquatics', 'DOL', 'Bengaluru');
  const orcas = team('Orca Swim Club', 'ORC', 'Mysuru');
  const user = (name, email, role, teamId = null, orgId = null) => (logins
    ? Number(run('INSERT INTO users (name, email, password_hash, role, team_id, org_id) VALUES (?,?,?,?,?,?)', name, email, hashPassword('password'), role, teamId, orgId).lastInsertRowid)
    : null);
  user('Super Admin', 'admin@swimmeet.local', 'admin');
  const coach1 = user('Priya Menon', 'coach@swimmeet.local', 'coach', sharks);
  const coach2 = user('Daniel Joseph', 'coach2@swimmeet.local', 'coach', dolphins);
  user('Results Operator', 'operator@swimmeet.local', 'operator');
  user('Meet Referee', 'referee@swimmeet.local', 'referee');
  user('Clerk of Course', 'clerk@swimmeet.local', 'clerk');
  user('Stroke Judge', 'judge@swimmeet.local', 'judge');
  const timers = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => user(`Lane ${n} Timekeeper`, n === 4 ? 'timer@swimmeet.local' : `timer${n}@swimmeet.local`, 'timekeeper'));
  const parent = user('Anita Rao', 'parent@swimmeet.local', 'parent', sharks);
  const swimUser = user('Arjun Rao', 'swimmer@swimmeet.local', 'swimmer', sharks);

  const first = { M: ['Arjun', 'Rohan', 'Kabir', 'Vihaan', 'Samarth', 'Ishaan', 'Vikram', 'Nikhil', 'Aditya', 'Pranav'],
    F: ['Meera', 'Ananya', 'Tanvi', 'Ishita', 'Kavya', 'Sara', 'Diya', 'Nithya', 'Riya', 'Aditi'] };
  const last = ['Rao', 'Sharma', 'Patel', 'Iyer', 'Menon', 'Khan', 'Das', 'Nair', 'Shetty', 'Reddy', 'Gowda', 'Hegde'];
  const swimmers = [];
  let i = 0;
  for (const [t, c] of [[sharks, coach1], [dolphins, coach2], [orcas, null]]) {
    for (const g of ['M', 'F']) {
      for (let k = 0; k < 6; k++, i++) {
        const year = 2010 + (i % 9);
        const dob = `${year}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`;
        const isArjun = t === sharks && g === 'M' && k === 0;
        swimmers.push(Number(run(`INSERT INTO swimmers (first_name, last_name, dob, gender, team_id, coach_id, user_id, parent_user_id, status) VALUES (?,?,?,?,?,?,?,?, 'active')`,
          first[g][(k * 3 + i) % 10], last[(i * 5) % 12], isArjun ? '2013-05-14' : dob, g, t, c,
          isArjun ? swimUser : null, isArjun || (t === sharks && g === 'F' && k === 0) ? parent : null).lastInsertRowid));
      }
    }
  }
  run(`INSERT INTO swimmers (first_name, last_name, dob, gender, team_id, status) VALUES ('Tara','Joshi','2014-08-02','F',?, 'pending')`, sharks);

  if (logins) {
    const arjun = get('SELECT id FROM swimmers WHERE user_id = ?', swimUser).id;
    [['2026-10-04', 'Freestyle', 50, 36120, 3, 'Good streamline off the wall; work on breathing pattern.'],
      ['2026-11-01', 'Freestyle', 50, 35010, 4, 'Faster turns. Keep the kick going in the last 10m.'],
      ['2026-12-06', 'Freestyle', 50, 34280, 4, 'New best in training.'],
      ['2026-11-15', 'Backstroke', 50, 41950, 3, 'Head position improving.']]
      .forEach(([d, s, dist, ms, rt, n]) => run('INSERT INTO progress (swimmer_id, coach_id, date, stroke, distance, time_ms, rating, notes) VALUES (?,?,?,?,?,?,?,?)', arjun, coach1, d, s, dist, ms, rt, n));
  }

  const { entryProblem } = require('./modules/entries');
  const { loadComp } = require('./modules/competitions');
  const { scoreEvent, laneOrder } = require('./modules/meet');
  const admin = { role: 'admin' };
  const rules = (o) => JSON.stringify({ max_events_per_swimmer: 4, max_events_per_day: 3, enforce_age_group: true, enforce_gender: true, allow_self_entry: true, ...o });
  const points = JSON.stringify({ individual: [9, 7, 6, 5, 4, 3, 2, 1], relay: [18, 14, 12, 10, 8, 6, 4, 2] });
  const groups = [['10 & Under', 0, 10], ['11-12', 11, 12], ['13-14', 13, 14], ['15 & Over', 15, 99]];
  // Typical times (ms) for a 13-year-old, scaled by age below.
  const BASE = { 'Freestyle-50': 32500, 'Backstroke-50': 38500, 'Breaststroke-50': 42500, 'Butterfly-50': 36500, 'Freestyle-100': 72000 };

  function makeComp(name, type, venue, start, end, status, open, close, programme) {
    const comp = Number(run(`INSERT INTO competitions (name, type, venue, start_date, end_date, pool_length, pool_unit, pool_width, pool_depth, lanes, age_ref_date, status, entry_open, entry_close, rules, points)
      VALUES (?,?,?,?,?,25,'m',21,2,8,?,?,?,?,?,?)`, name, type, venue, start, end, start, status, open, close, rules({}), points).lastInsertRowid);
    const ag = groups.map(([n, a, z]) => Number(run('INSERT INTO age_groups (competition_id, name, min_age, max_age) VALUES (?,?,?,?)', comp, n, a, z).lastInsertRowid));
    let num = 0;
    for (const [dist, stroke, day] of programme) {
      for (const g of ag) for (const sex of ['F', 'M']) run('INSERT INTO events (competition_id, number, distance, stroke, gender, age_group_id, session_day) VALUES (?,?,?,?,?,?,?)', comp, ++num, dist, stroke, sex, g, day);
    }
    run(`INSERT INTO events (competition_id, number, distance, stroke, gender, age_group_id, is_relay, session_day) VALUES (?,?,100,'Freestyle Relay','X',NULL,1,2)`, comp, ++num);
    return comp;
  }
  function enter(comp, filter = () => true) {
    const c = loadComp(comp);
    for (const sid of swimmers) {
      const s = get('SELECT * FROM swimmers WHERE id = ?', sid);
      const age = new Date(c.age_ref_date).getUTCFullYear() - Number(s.dob.slice(0, 4));
      for (const e of all('SELECT * FROM events WHERE competition_id = ? AND is_relay = 0 ORDER BY number', comp).filter(filter)) {
        const base = BASE[`${e.stroke}-${e.distance}`] || 40000;
        const seed = Math.round(base * (1 + Math.max(0, 14 - age) * 0.06) * (s.gender === 'F' ? 1.05 : 1) * (0.94 + rand() * 0.14));
        if (!entryProblem(c, e, s, seed, admin)) run('INSERT INTO entries (event_id, swimmer_id, team_id, seed_time_ms) VALUES (?,?,?,?)', e.id, sid, s.team_id, seed);
      }
    }
  }

  // Past meet with official results (results, rankings and team points pages).
  const autumn = makeComp('Autumn Club Championship 2026', 'club', 'City Aquatic Centre, Bengaluru', '2026-11-14', '2026-11-15', 'entries_open', '2026-10-15', '2026-11-08',
    [[50, 'Freestyle', 1], [50, 'Backstroke', 1], [50, 'Breaststroke', 2], [100, 'Freestyle', 2]]);
  enter(autumn);
  for (const e of all('SELECT * FROM events WHERE competition_id = ? AND is_relay = 0', autumn)) {
    const list = all('SELECT * FROM entries WHERE event_id = ? ORDER BY seed_time_ms', e.id);
    const order = laneOrder(8);
    list.forEach((en, k) => {
      const dq = rand() < 0.03;
      const t = Math.round(en.seed_time_ms * (0.97 + rand() * 0.06));
      run(`UPDATE entries SET heat = ?, lane = ?, result_ms = ?, result_status = ? , timed_at = datetime('2026-11-14 10:00:00') WHERE id = ?`,
        Math.floor(k / 8) + 1, order[k % 8], dq ? null : t, dq ? 'DQ' : 'OK', en.id);
    });
    run(`UPDATE events SET status = 'official' WHERE id = ?`, e.id);
    scoreEvent(e.id);
  }
  run(`UPDATE competitions SET status = 'finished' WHERE id = ?`, autumn);

  // Upcoming meet, entries open (Excel heat upload, auto heats and timekeeping can be tried on it).
  const winter = makeComp('Winter Invitational 2026', 'invitation', 'City Aquatic Centre, Bengaluru', '2026-12-27', '2026-12-28', 'entries_open', '2026-12-01', '2026-12-24',
    [[50, 'Freestyle', 1], [50, 'Backstroke', 1], [100, 'Freestyle', 2], [50, 'Breaststroke', 2]]);
  enter(winter, (e) => e.session_day === 1);
  if (logins) timers.forEach((uid, k) => run('INSERT INTO lane_assignments (competition_id, user_id, lane) VALUES (?,?,?)', winter, uid, k + 1));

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
  if (!get('SELECT id FROM certificate_templates LIMIT 1')) designs.forEach(([n, d]) => run('INSERT INTO certificate_templates (name, design) VALUES (?,?)', n, JSON.stringify({ ...DEFAULT_DESIGN, ...d })));
  return { swimmers, sharks };
}

const ACADEMIES = [
  {
    name: 'Lanefour Aquatics', city: 'Bengaluru', founded: 2011, featured: 1, cover: 'photo:squad',
    tagline: 'Learn-to-swim to state squad, in two heated pools in south Bengaluru',
    about: 'Lanefour started with six children in a hotel pool in Jayanagar and now coaches more than 400 swimmers a week across two pools.\n\nEvery batch has at most eight swimmers per coach in the learn-to-swim levels. Swimmers move up when they pass the level test, not by age, and parents get a written progress card each term.',
    branches: [
      ['Jayanagar pool', 'Jayanagar 4th Block', 25, 6, 1, 1, 'Changing rooms, Hot showers, Spectator gallery, Parking', 'Mon–Sat 6 am–8 pm', 'photo:water'],
      ['HSR Layout pool', 'HSR Layout Sector 2', 25, 5, 0, 0, 'Changing rooms, Lockers, Café', 'Tue–Sun 6 am–7 pm', 'photo:outdoor'],
    ],
    programs: [
      ['Parent & toddler splash', 'toddler', 2, 4, 2, 30, 2800, 'A parent in the water with the child: songs, floating, blowing bubbles and getting comfortable with water on the face.'],
      ['Learn to swim', 'learn', 5, 8, 3, 45, 3200, 'Floating, kicking, front crawl arms and safe entries. Ends with a 15 m unaided swim and a deep-water test.'],
      ['Stroke development', 'intermediate', 8, 14, 3, 60, 3800, 'All four strokes, legal turns and dives, building up to 200 m continuous swimming.'],
      ['Competitive squad', 'competitive', 10, 18, 5, 90, 5500, 'Pool sessions plus dryland twice a week. Squad swimmers race the club and state meets on the Swim Guru calendar.'],
      ['Adult beginners', 'adult', 18, null, 3, 45, 3500, 'For adults who never learned, or learned and lost confidence. Small groups, shallow end first.'],
    ],
  },
  {
    name: 'BlueTile Swim School', city: 'Bengaluru', founded: 2016, featured: 1, cover: 'photo:outdoor',
    tagline: 'Evening and weekend batches for working families in east Bengaluru',
    about: 'BlueTile runs morning, evening and weekend batches so children can swim after school and parents can swim in the next lane.\n\nOur pools are chlorinated and tested twice a day, and every session has a lifeguard on the deck in addition to the coach.',
    branches: [
      ['Whitefield pool', 'Whitefield', 25, 6, 1, 1, 'Changing rooms, Hot showers, Lockers, Parking', 'Mon–Sun 6 am–9 pm', 'photo:stroke'],
      ['Indiranagar pool', 'Indiranagar', 20, 4, 1, 0, 'Changing rooms, Viewing area', 'Mon–Sat 7 am–8 pm', 'photo:float'],
    ],
    programs: [
      ['Little swimmers', 'learn', 5, 7, 2, 40, 2900, 'Water confidence and the first strokes for children who are new to the pool.'],
      ['Beginner strokes', 'beginner', 7, 12, 3, 45, 3000, 'Front crawl and backstroke with breathing, plus survival skills: treading water and floating for a minute.'],
      ['Junior improvers', 'intermediate', 9, 14, 3, 60, 3600, 'Breaststroke and butterfly, flip turns and an introduction to sets on the pace clock.'],
      ['Lap & fitness', 'fitness', 16, null, 6, 60, 2200, 'Lane booking for confident swimmers, with a coach on deck who writes a weekly set.'],
    ],
  },
  {
    name: 'Deep End Academy', city: 'Bengaluru', founded: 2008, featured: 0, cover: 'photo:stroke',
    tagline: 'Race-focused coaching for swimmers who want to compete',
    about: 'Deep End is a performance academy. Most of our swimmers race at district and state level, and several have gone on to national age-group meets.\n\nNew swimmers join after a short assessment so we can place them in the right group.',
    branches: [
      ['Malleshwaram pool', 'Malleshwaram', 50, 8, 0, 0, 'Starting blocks, Electronic timing, Gym, Changing rooms', 'Mon–Sat 5:30 am–8 pm', 'photo:flags'],
      ['Yelahanka pool', 'Yelahanka New Town', 25, 6, 1, 1, 'Changing rooms, Hot showers', 'Mon–Sat 6 am–7 pm', 'photo:water'],
    ],
    programs: [
      ['Pre-squad', 'advanced', 9, 13, 4, 75, 4500, 'Technique and aerobic base for swimmers who can already swim 200 m of all four strokes.'],
      ['Performance squad', 'competitive', 12, 18, 6, 120, 6000, 'Long-course training, video analysis every month, race planning and a gym programme.'],
      ['Learn to swim', 'learn', 6, 9, 3, 45, 3100, 'Our feeder programme. Swimmers who show interest move into pre-squad.'],
    ],
  },
  {
    name: 'Chamundi Swim Club', city: 'Mysuru', founded: 2014, featured: 0, cover: 'photo:open2',
    tagline: 'Mysuru’s club for learners, racers and masters',
    about: 'A members’ club with batches for every age, from six-year-olds on their first lengths to masters swimmers training for open-water races in the Kabini backwaters.',
    branches: [['Kuvempunagar pool', 'Kuvempunagar', 25, 6, 0, 0, 'Changing rooms, Lockers, Parking', 'Mon–Sun 6 am–7 pm', 'photo:open']],
    programs: [
      ['Learn to swim', 'learn', 6, 10, 3, 45, 2200, 'From water confidence to 25 m of front crawl.'],
      ['Beginner strokes', 'beginner', 8, 14, 3, 45, 2400, 'All four strokes and safe diving from the side.'],
      ['Club squad', 'competitive', 10, 18, 5, 90, 3800, 'Training for district, state and open-water races.'],
      ['Masters & adults', 'adult', 18, null, 3, 60, 2500, 'Technique and fitness for adults, from beginners to triathletes.'],
    ],
  },
];
const BATCH_TIMES = [['Mon,Wed,Fri', '06:30', '07:15'], ['Tue,Thu,Sat', '17:00', '17:45'], ['Sat,Sun', '08:00', '09:00'], ['Mon,Wed,Fri', '18:00', '19:00'], ['Mon,Tue,Wed,Thu,Fri', '05:30', '07:00']];

function seedAcademies({ logins, swimmers = [] }) {
  for (const [ai, a] of ACADEMIES.entries()) {
    const org = Number(run(`INSERT INTO organizations (name, slug, kind, tagline, about, city, email, founded, cover_url, status, featured)
      VALUES (?,?, 'academy', ?,?,?,?,?,?, 'active', ?)`, a.name, slugify(a.name), a.tagline, a.about, a.city, `hello@${slugify(a.name).replace(/-/g, '')}.example`, a.founded, a.cover, a.featured).lastInsertRowid);
    const branches = a.branches.map(([name, area, len, lanes, indoor, heated, fac, hours, image]) => Number(run(`INSERT INTO branches (org_id, name, area, city, pool_length, lanes, indoor, heated, facilities, hours, image_url)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`, org, name, area, a.city, len, lanes, indoor, heated, fac, hours, image).lastInsertRowid));
    let coaches = [];
    if (logins) {
      coaches = [`Coach ${['Ravi', 'Sneha', 'Farhan'][ai % 3]} ${['Kumar', 'Bhat', 'Ali'][ai % 3]}`, `Coach ${['Lakshmi', 'Joel', 'Deepa', 'Manoj'][ai % 4]}`].map((n, k) =>
        Number(run(`INSERT INTO users (name, email, password_hash, role, org_id) VALUES (?,?,?, 'coach', ?)`, n, ai === 0 && k === 0 ? 'coach3@swimmeet.local' : `coach-${ai}-${k}@swimmeet.local`, hashPassword('password'), org).lastInsertRowid));
      if (ai === 0) run(`INSERT INTO users (name, email, password_hash, role, org_id) VALUES ('Lanefour Front Desk', 'academy@swimmeet.local', ?, 'academy', ?)`, hashPassword('password'), org);
    }
    a.programs.forEach(([name, level, amin, amax, spw, mins, fee, desc], pi) => {
      const pid = Number(run(`INSERT INTO programs (org_id, name, level, age_min, age_max, description, sessions_per_week, session_minutes, fee, fee_period)
        VALUES (?,?,?,?,?,?,?,?,?, 'month')`, org, name, level, amin, amax, desc, spw, mins, fee).lastInsertRowid);
      const nb = level === 'competitive' ? 1 : 2;
      for (let k = 0; k < nb; k++) {
        const [days, st, en] = level === 'competitive' ? BATCH_TIMES[4] : BATCH_TIMES[(pi + k) % 4];
        const mins2 = (Number(en.slice(0, 2)) * 60 + Number(en.slice(3))) - (Number(st.slice(0, 2)) * 60 + Number(st.slice(3)));
        const end = mins2 === mins ? en : (() => { const t = Number(st.slice(0, 2)) * 60 + Number(st.slice(3)) + mins; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; })();
        run(`INSERT INTO batches (program_id, branch_id, coach_id, name, days, start_time, end_time, capacity) VALUES (?,?,?,?,?,?,?,?)`,
          pid, branches[(pi + k) % branches.length], coaches.length ? coaches[(pi + k) % coaches.length] : null,
          `${['Morning', 'Evening', 'Weekend', 'Evening'][(pi + k) % 4]} ${String.fromCharCode(65 + k)}`, days, st, end, level === 'toddler' ? 6 : 12);
      }
    });
  }
  // Demo members and attendance for Lanefour (local trial only).
  if (logins && swimmers.length) {
    const batches = all(`SELECT b.*, p.fee, p.age_min, p.age_max FROM batches b JOIN programs p ON p.id = b.program_id WHERE p.org_id = (SELECT id FROM organizations ORDER BY id LIMIT 1)`);
    const { ageOn } = require('./core');
    const today = new Date();
    const iso = (d) => d.toISOString().slice(0, 10);
    const start = iso(new Date(today.getTime() - 20 * 864e5));
    const end = new Date(today.getTime() + 10 * 864e5);
    for (const sid of swimmers.slice(0, 22)) {
      const s = get('SELECT * FROM swimmers WHERE id = ?', sid);
      const age = ageOn(s.dob);
      const b = batches.find((x) => (x.age_min ?? 0) <= age && (x.age_max ?? 99) >= age);
      if (!b) continue;
      const paid = rand() > 0.25 ? 1 : 0;
      run(`INSERT INTO memberships (swimmer_id, batch_id, start_date, end_date, amount, status, paid, pay_method) VALUES (?,?,?,?,?, 'active', ?, ?)`, sid, b.id, start, iso(end), b.fee, paid, paid ? 'upi' : null);
      for (let d = 14; d >= 1; d--) {
        const day = new Date(today.getTime() - d * 864e5);
        const dn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day.getUTCDay()];
        if (b.days.split(',').includes(dn)) run(`INSERT OR IGNORE INTO attendance (batch_id, swimmer_id, date, status) VALUES (?,?,?,?)`, b.id, sid, iso(day), rand() > 0.15 ? 'P' : rand() > 0.5 ? 'L' : 'A');
      }
    }
    run(`INSERT INTO enquiries (kind, name, email, phone, org_id, program_id, message) VALUES ('trial', 'Shalini Hegde', 'shalini@example.com', '9845000000',
      (SELECT id FROM organizations ORDER BY id LIMIT 1), (SELECT id FROM programs ORDER BY id LIMIT 1 OFFSET 1), 'Daughter is 6, can float but scared of deep water.')`);
  }
}

const CATEGORIES = [['Goggles', 1], ['Caps & swimwear', 2], ['Towels & robes', 3], ['Bags & bottles', 4], ['Training aids', 5]];
const PRODUCTS = [
  ['Goggles', 'Racing mirror goggles', 1299, 1599, ['photo:goggles', 'photo:stroke'], 1, 'Low-profile racing goggles with mirrored lenses that cut glare under outdoor lights and floodlit meets.',
    'Mirrored polycarbonate lenses with anti-fog coating\nFour interchangeable nose bridges\nDouble silicone head strap\nRinse in fresh water after use and dry in the shade', [['Smoke mirror', 12], ['Blue mirror', 8], ['Gold mirror', 3]]],
  ['Goggles', 'Junior training goggles', 549, null, ['photo:stroke'], 1, 'Soft-seal goggles sized for faces aged 6 to 14, with a one-pull strap that children can adjust themselves.',
    'Soft silicone seals\nUV-protected anti-fog lenses\nSuits ages 6–14', [['Aqua', 20], ['Pink', 15], ['Yellow', 0]]],
  ['Caps & swimwear', 'Silicone swim cap', 449, null, ['photo:open2'], 0, 'Thick silicone cap that keeps long hair in and stays put through tumble turns.',
    '100% silicone\nFits most adults and teens\nDust with talc before storing', [['Black', 30], ['Navy', 18], ['Red', 9], ['White', 6]]],
  ['Caps & swimwear', 'Chlorine-resistant training costume', 1499, 1799, ['photo:float'], 0, 'Training costume in a polyester fabric that keeps its shape after months of chlorinated pool sessions.',
    'Chlorine-resistant polyester\nFully lined front\nSizes by age: 8, 10, 12, 14 and adult S/M/L', [['Age 8', 4], ['Age 10', 6], ['Age 12', 6], ['Age 14', 3], ['Adult S', 5], ['Adult M', 5], ['Adult L', 2]]],
  ['Towels & robes', 'Microfibre pool towel', 799, 999, ['photo:towels'], 1, 'Light, quick-drying towel that folds into a kit bag pocket and is dry again before the next session.',
    'Microfibre, 400 gsm\nMedium 70 × 140 cm, Large 90 × 180 cm\nMachine wash at 30°C, no fabric softener', [['Medium', 25], ['Large', 14]]],
  ['Towels & robes', 'Cotton deck towel', 999, null, ['photo:towelsWhite'], 0, 'Heavy cotton towel for the walk from pool to changing room.',
    '100% cotton terry, 550 gsm\n75 × 150 cm', [['White', 16]]],
  ['Towels & robes', 'Hooded changing robe', 1899, 2299, ['photo:towel'], 0, 'Towelling robe with a hood, for changing on the pool deck and staying warm between races.',
    'Cotton towelling\nKangaroo pocket\nSizes: Junior, S/M, L/XL', [['Junior', 5], ['S/M', 7], ['L/XL', 4]]],
  ['Bags & bottles', 'Wet and dry swim backpack, 30 L', 2499, 2999, ['photo:bagBlack', 'photo:bagRed'], 1, 'Backpack with a separate waterproof bottom compartment for wet kit, so books and phones stay dry.',
    '30 litres\nVentilated wet compartment\nPadded laptop sleeve\nWipe clean', [['Black', 11]]],
  ['Bags & bottles', 'Team kit bag', 1799, null, ['photo:bagRed'], 0, 'Roomy shoulder bag for meet days: towel, two costumes, caps, goggles and lunch.',
    '45 litres\nShoe pocket at the end\nShoulder strap and handles', [['Red', 7], ['Black', 9]]],
  ['Bags & bottles', 'Insulated bottle, 750 ml', 699, null, ['photo:bottle'], 0, 'Steel bottle that keeps water cold through a two-hour session in the sun.',
    'Double-wall stainless steel\nLeak-proof lid\nHand wash only', [['Steel', 22], ['Black', 14]]],
  ['Training aids', 'EVA kickboard', 649, null, ['photo:water'], 0, 'Dense foam kickboard for kick sets and learn-to-swim lessons.',
    'Closed-cell EVA foam\nJunior 40 cm, Senior 45 cm', [['Junior', 18], ['Senior', 13]]],
  ['Training aids', 'Pull buoy', 499, null, ['photo:squad'], 0, 'Figure-eight float held between the thighs for arms-only sets.',
    'EVA foam\nOne size', [['Standard', 26]]],
];
function seedStore() {
  const catIds = {};
  for (const [name, sort] of CATEGORIES) catIds[name] = Number(run('INSERT INTO product_categories (name, slug, sort) VALUES (?,?,?)', name, slugify(name), sort).lastInsertRowid);
  for (const [cat, name, price, mrp, images, featured, desc, details, variants] of PRODUCTS) {
    const pid = Number(run(`INSERT INTO products (category_id, name, slug, brand, description, details, price, mrp, images, featured) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      catIds[cat], name, slugify(name), 'Swim Guru Essentials', desc, details, price, mrp, JSON.stringify(images), featured).lastInsertRowid);
    variants.forEach(([label, stock], k) => run('INSERT INTO product_variants (product_id, label, sku, stock) VALUES (?,?,?,?)', pid, label, `SG-${pid}-${k + 1}`, stock));
  }
}
function seedOrders() {
  const { quote } = require('./modules/store');
  const v = all('SELECT id FROM product_variants WHERE stock > 3 LIMIT 6');
  const mk = (number, name, email, items, status, method, payStatus, daysAgo) => {
    const q = quote(items);
    const at = new Date(Date.now() - daysAgo * 864e5).toISOString().replace('T', ' ').slice(0, 19);
    const id = Number(run(`INSERT INTO orders (number, name, email, phone, address1, city, state, pincode, subtotal, shipping, total, status, pay_method, pay_status, created_at, updated_at, carrier, tracking_no)
      VALUES (?,?,?,?, '12 3rd Cross Road', 'Bengaluru', 'Karnataka', '560041', ?,?,?,?,?,?,?,?,?,?)`, number, name, email, '9876500000', q.subtotal, q.shipping, q.total, status, method, payStatus, at, at,
    ['shipped', 'delivered'].includes(status) ? 'Delhivery' : null, ['shipped', 'delivered'].includes(status) ? 'DLV' + number.slice(-6) : null).lastInsertRowid);
    q.lines.forEach((l) => run('INSERT INTO order_items (order_id, product_id, variant_id, name, variant, price, qty) VALUES (?,?,?,?,?,?,?)', id, l.product_id, l.variant_id, l.name, l.variant, l.price, l.qty));
    for (const s of ['placed', 'packed', 'shipped', 'delivered']) {
      run(`INSERT INTO order_events (order_id, status, note, created_at) VALUES (?,?,?,?)`, id, s, s === 'shipped' ? `Delhivery DLV${number.slice(-6)}` : null, at);
      if (s === status) break;
    }
  };
  mk('SG2612-DEMO01', 'Kavitha Nair', 'kavitha@example.com', [{ variant_id: v[0].id, qty: 1 }, { variant_id: v[3].id, qty: 2 }], 'delivered', 'razorpay', 'paid', 9);
  mk('SG2612-DEMO02', 'Rahul Shetty', 'rahul@example.com', [{ variant_id: v[1].id, qty: 1 }], 'shipped', 'cod', 'unpaid', 3);
  mk('SG2612-DEMO03', 'Fatima Sheikh', 'fatima@example.com', [{ variant_id: v[4].id, qty: 1 }, { variant_id: v[5].id, qty: 1 }], 'placed', 'razorpay', 'paid', 0);
}

function seed({ reset = false, logins = true } = {}) {
  if (reset) { run('PRAGMA foreign_keys = OFF'); for (const t of TABLES) run(`DELETE FROM ${t}`); run('PRAGMA foreign_keys = ON'); }
  tx(() => {
    const { swimmers } = seedMeets({ logins });
    seedAcademies({ logins, swimmers });
    seedStore();
    if (logins) {
      run(`INSERT INTO users (name, email, password_hash, role) VALUES ('Store Manager', 'store@swimmeet.local', ?, 'store')`, hashPassword('password'));
      seedOrders();
    }
    for (const k of ['seeded_meets', 'seeded_academies', 'seeded_store']) run(`INSERT INTO settings (key, value) VALUES (?, '1') ON CONFLICT (key) DO NOTHING`, k);
  });
  console.log(logins ? 'Demo data loaded. All demo accounts use the password "password".' : 'Showcase content loaded (no demo logins).');
}

// A live site: load each part of the showcase content once, and only into an empty table, so nothing the
// owner created is touched. Each part remembers that it ran (settings.seeded_<part>), so deleted demo
// records never come back.
function seedShowcase() {
  const parts = [
    ['meets', 'competitions', () => seedMeets({ logins: false })],
    ['academies', 'organizations', () => seedAcademies({ logins: false })],
    ['store', 'products', () => seedStore()],
  ];
  for (const [part, table, load] of parts) {
    const key = `seeded_${part}`;
    if (get('SELECT value FROM settings WHERE key = ?', key)) continue;
    try {
      if (!get(`SELECT id FROM ${table} LIMIT 1`)) { tx(load); console.log(`Showcase ${part} loaded (no demo logins).`); }
    } catch (e) { console.error(`Showcase ${part} skipped:`, e.message); }
    run(`INSERT INTO settings (key, value) VALUES (?, '1') ON CONFLICT (key) DO NOTHING`, key);
  }
}

if (require.main === module) seed({ reset: true });
module.exports = { seed, seedShowcase };
