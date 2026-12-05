// The Web, step 6e (WEB-PLAN-2026-12-04.md): random NPCs and places.
// Pure data and functions, shared by the browser (＋ Random NPC / ＋ Random
// place on the Web) and the tests. Nothing leaves the browser: no external
// services. Every result is a suggestion the Storyteller edits before adding.
//
// gen.npc({ line, factions, places, year, heritage, rng }) →
//   { name, line, role, faction_id, public_text, notes }
// gen.place({ line, factions, types, year, rng }) →
//   { name, line, kind, controller_id, description, notes }
// rng is () => [0, 1); tests pass a seeded one.
(function (root) {
  const pick = (rng, a) => a[Math.floor(rng() * a.length)];
  const chance = (rng, p) => rng() < p;

  // ── Names ──────────────────────────────────────────────────────────────────
  // Each heritage has given names that were common before about 1960 (old) and
  // since (new), and surnames. The setting's year leans the draw: a 1920s city
  // draws almost only old names, a modern one mostly new ones (older NPCs keep
  // older names, so some always come through).
  const NAMES = {
    anglo: { label: 'English-speaking',
      old: { m: ['Arthur', 'Walter', 'Harold', 'Frank', 'George', 'Edward', 'Raymond', 'Howard', 'Clarence', 'Herbert', 'Lloyd', 'Eugene'],
             f: ['Dorothy', 'Mildred', 'Helen', 'Margaret', 'Ruth', 'Evelyn', 'Florence', 'Edith', 'Gladys', 'Irene', 'Bernice', 'Hazel'] },
      new: { m: ['Jason', 'Ryan', 'Tyler', 'Kyle', 'Brandon', 'Dylan', 'Logan', 'Cody', 'Travis', 'Scott', 'Derek', 'Shane'],
             f: ['Jessica', 'Ashley', 'Brittany', 'Megan', 'Kayla', 'Amber', 'Courtney', 'Lauren', 'Heather', 'Madison', 'Kelsey', 'Taylor'] },
      sur: ['Whitaker', 'Holloway', 'Crane', 'Pritchard', 'Ashford', 'Barlow', 'Fenwick', 'Hale', 'Marsh', 'Thorne', 'Caldwell', 'Pruitt', 'Sutton', 'Webb'] },
    african_american: { label: 'African American',
      old: { m: ['Otis', 'Clarence', 'Willie', 'Booker', 'Roosevelt', 'Leroy', 'Ernest', 'Cleveland', 'Percy', 'Moses'],
             f: ['Mattie', 'Hattie', 'Odessa', 'Lucille', 'Ella', 'Bessie', 'Viola', 'Corinne', 'Mamie', 'Pearl'] },
      new: { m: ['Darnell', 'Jamal', 'Terrence', 'DeShawn', 'Malik', 'Andre', 'Marcus', 'Jalen', 'Isaiah', 'Tyrone'],
             f: ['Keisha', 'Tamika', 'Aaliyah', 'Imani', 'Latoya', 'Jasmine', 'Monique', 'Destiny', 'Shanice', 'Ebony'] },
      sur: ['Washington', 'Jefferson', 'Booker', 'Freeman', 'Coleman', 'Gaines', 'Holloway', 'Banks', 'Dorsey', 'Mayfield', 'Pettaway', 'Toussaint'] },
    irish: { label: 'Irish',
      old: { m: ['Patrick', 'Michael', 'Cornelius', 'Thomas', 'Dennis', 'Timothy', 'Francis', 'Eamon', 'Seamus', 'Brendan'],
             f: ['Bridget', 'Nora', 'Mary Kate', 'Agnes', 'Kathleen', 'Maureen', 'Eileen', 'Honora', 'Margaret', 'Siobhan'] },
      new: { m: ['Connor', 'Liam', 'Ronan', 'Declan', 'Kieran', 'Cian', 'Aidan', 'Niall', 'Rory', 'Shane'],
             f: ['Aoife', 'Niamh', 'Ciara', 'Saoirse', 'Erin', 'Orla', 'Caitlin', 'Shannon', 'Róisín', 'Grainne'] },
      sur: ['Doyle', 'Callahan', 'Mulcahy', 'Brennan', 'Keane', 'Quinlan', 'Halloran', 'Flanagan', 'Moran', 'Tierney', 'Dunleavy', 'Corcoran'] },
    italian: { label: 'Italian',
      old: { m: ['Salvatore', 'Giuseppe', 'Vincenzo', 'Carmine', 'Angelo', 'Domenico', 'Rocco', 'Luigi', 'Antonio', 'Pasquale'],
             f: ['Concetta', 'Rosaria', 'Filomena', 'Carmela', 'Assunta', 'Giuseppina', 'Lucia', 'Teresa', 'Annunziata', 'Maria'] },
      new: { m: ['Marco', 'Nicky', 'Anthony', 'Dominic', 'Joey', 'Vince', 'Matteo', 'Luca', 'Paulie', 'Gino'],
             f: ['Gina', 'Angela', 'Francesca', 'Nicole', 'Daniela', 'Gianna', 'Toni', 'Alessandra', 'Bianca', 'Sofia'] },
      sur: ['Morelli', 'Esposito', 'Ricci', 'Lombardi', 'Ferrante', 'DeLuca', 'Caruso', 'Bellini', 'Gallo', 'Marino', 'Santangelo', 'Vitale'] },
    jewish: { label: 'Jewish',
      old: { m: ['Morris', 'Isidore', 'Abraham', 'Sol', 'Hyman', 'Max', 'Irving', 'Sidney', 'Herschel', 'Nathan'],
             f: ['Esther', 'Sadie', 'Rose', 'Ida', 'Bella', 'Fanny', 'Minnie', 'Rivka', 'Golda', 'Pearl'] },
      new: { m: ['Josh', 'Ari', 'Eli', 'Noah', 'Ethan', 'Seth', 'Adam', 'Daniel', 'Jonah', 'Micah'],
             f: ['Rachel', 'Rebecca', 'Leah', 'Talia', 'Miriam', 'Hannah', 'Shira', 'Naomi', 'Abby', 'Dana'] },
      sur: ['Rosen', 'Feldman', 'Abramowitz', 'Kaplan', 'Weiss', 'Shapiro', 'Levitt', 'Gold', 'Horowitz', 'Rubin', 'Mandel', 'Stern'] },
    slavic: { label: 'Polish and Slavic',
      old: { m: ['Stanisław', 'Wojciech', 'Józef', 'Kazimierz', 'Bogdan', 'Mikhail', 'Pavel', 'Stefan', 'Ivan', 'Tadeusz'],
             f: ['Jadwiga', 'Stanisława', 'Halina', 'Irena', 'Olga', 'Zofia', 'Wanda', 'Anastasia', 'Lyudmila', 'Bronisława'] },
      new: { m: ['Pawel', 'Dmitri', 'Tomasz', 'Kuba', 'Nikolai', 'Sasha', 'Marek', 'Artem', 'Lukas', 'Andrej'],
             f: ['Agnieszka', 'Kasia', 'Natalia', 'Oksana', 'Daria', 'Marta', 'Irina', 'Ewa', 'Yana', 'Milena'] },
      sur: ['Kowalski', 'Nowak', 'Wiśniewski', 'Zielinski', 'Petrov', 'Sokolov', 'Novák', 'Horvat', 'Dąbrowski', 'Volkov', 'Kravets', 'Lewandowski'] },
    german: { label: 'German',
      old: { m: ['Heinrich', 'Wilhelm', 'Otto', 'Friedrich', 'Gustav', 'Ernst', 'Karl', 'Ludwig', 'Hermann', 'August'],
             f: ['Gertrude', 'Hildegard', 'Frieda', 'Elsa', 'Wilhelmina', 'Lotte', 'Greta', 'Hedwig', 'Ilse', 'Margarete'] },
      new: { m: ['Lukas', 'Jonas', 'Felix', 'Tobias', 'Niklas', 'Jan', 'Kai', 'Florian', 'Sven', 'Moritz'],
             f: ['Anja', 'Katrin', 'Lena', 'Jana', 'Svenja', 'Nina', 'Sabine', 'Mia', 'Julia', 'Franziska'] },
      sur: ['Brandt', 'Vogel', 'Hartmann', 'Krüger', 'Schreiber', 'Becker', 'Engel', 'Fuchs', 'Kessler', 'Albrecht', 'Steiner', 'Wolff'] },
    hispanic: { label: 'Hispanic and Latino',
      old: { m: ['Ramón', 'Esteban', 'Ignacio', 'Rodolfo', 'Aurelio', 'Felipe', 'Ernesto', 'Salvador', 'Jesús', 'Tomás'],
             f: ['Guadalupe', 'Consuelo', 'Dolores', 'Esperanza', 'Refugio', 'Rosario', 'Socorro', 'Amparo', 'Pilar', 'Mercedes'] },
      new: { m: ['Diego', 'Javier', 'Luis', 'Mateo', 'Alejandro', 'Adrián', 'Carlos', 'Rafa', 'Héctor', 'Iván'],
             f: ['Marisol', 'Yesenia', 'Daniela', 'Valeria', 'Ximena', 'Lupe', 'Camila', 'Graciela', 'Itzel', 'Paola'] },
      sur: ['Delgado', 'Fuentes', 'Ibarra', 'Montoya', 'Salazar', 'Villanueva', 'Cordero', 'Escobedo', 'Quintana', 'Rivas', 'Navarro', 'Beltrán'] },
    chinese: { label: 'Chinese',
      old: { m: ['Wing', 'Kwok-Leung', 'Chi-Keung', 'Hon', 'Ming', 'Shu', 'Bao', 'Kuan', 'Yat-Sen', 'Fook'],
             f: ['Mei-Ling', 'Lai-Ching', 'Siu-Wah', 'Ying', 'Lian', 'Jing', 'Xiu', 'Chun', 'Hua', 'Yuet'] },
      new: { m: ['Kevin', 'Wei', 'Jun', 'Hao', 'Eric', 'Zhen', 'Bowen', 'Jason', 'Yi', 'Raymond'],
             f: ['Grace', 'Lily', 'Xin', 'Joy', 'Fang', 'Vivian', 'Mei', 'Yan', 'Cindy', 'Tina'] },
      sur: ['Chan', 'Wong', 'Leung', 'Lau', 'Zhou', 'Huang', 'Tsang', 'Lam', 'Fong', 'Kwan', 'Liang', 'Tang'] },
    japanese: { label: 'Japanese',
      old: { m: ['Hiroshi', 'Kenji', 'Takeo', 'Masaru', 'Isamu', 'Saburo', 'Tadashi', 'Minoru', 'Shigeru', 'Yoshio'],
             f: ['Hanako', 'Kiyoko', 'Fumiko', 'Sachiko', 'Michiko', 'Haruko', 'Toshiko', 'Setsuko', 'Kazuko', 'Chiyo'] },
      new: { m: ['Daichi', 'Ren', 'Kenta', 'Sho', 'Yuto', 'Haruto', 'Riku', 'Takumi', 'Sota', 'Kaito'],
             f: ['Yui', 'Aoi', 'Mio', 'Rin', 'Sakura', 'Hina', 'Nanami', 'Emi', 'Mika', 'Yuna'] },
      sur: ['Tanaka', 'Matsuda', 'Okada', 'Nakamura', 'Fujita', 'Ishikawa', 'Kobayashi', 'Hayashi', 'Mori', 'Shimizu', 'Yamaguchi', 'Inoue'] },
    korean: { label: 'Korean',
      old: { m: ['Young-ho', 'Sang-woo', 'Dong-su', 'Chul-soo', 'Byung-ho', 'Kwang-ho'], f: ['Soon-ja', 'Young-ja', 'Mi-kyung', 'Kyung-hee', 'Ok-soon', 'Jung-sook'] },
      new: { m: ['Min-jun', 'Ji-ho', 'Hyun-woo', 'Daniel', 'Jae', 'Sung-min'], f: ['Ji-woo', 'Seo-yeon', 'Ha-eun', 'Grace', 'Min-ji', 'Yuna'] },
      sur: ['Kim', 'Park', 'Choi', 'Jung', 'Kang', 'Yoon', 'Han', 'Oh', 'Seo', 'Lim'] },
    vietnamese: { label: 'Vietnamese',
      old: { m: ['Văn', 'Đức', 'Quang', 'Thành', 'Minh', 'Hùng'], f: ['Lan', 'Huong', 'Thu', 'Mai', 'Hoa', 'Ngoc'] },
      new: { m: ['Khoa', 'Bao', 'Tuan', 'Kevin', 'Long', 'Danny'], f: ['Linh', 'Vy', 'Tram', 'Anh', 'Kim', 'Tiffany'] },
      sur: ['Nguyen', 'Tran', 'Le', 'Pham', 'Hoang', 'Vu', 'Dang', 'Bui', 'Do', 'Ngo'] },
    south_asian: { label: 'South Asian',
      old: { m: ['Ramesh', 'Prakash', 'Harbans', 'Gurdev', 'Mohinder', 'Venkatesh', 'Sunil', 'Ashok', 'Rajendra', 'Mahmood'],
             f: ['Kamala', 'Savitri', 'Lakshmi', 'Pushpa', 'Kaushalya', 'Saroj', 'Usha', 'Amrit', 'Nirmala', 'Shanti'] },
      new: { m: ['Arjun', 'Rohan', 'Vikram', 'Neil', 'Dev', 'Sameer', 'Karan', 'Imran', 'Rahul', 'Nikhil'],
             f: ['Priya', 'Anjali', 'Neha', 'Divya', 'Simran', 'Ayesha', 'Riya', 'Kavya', 'Meera', 'Sana'] },
      sur: ['Patel', 'Sharma', 'Iyer', 'Singh', 'Chaudhry', 'Reddy', 'Banerjee', 'Kapoor', 'Malik', 'Desai', 'Menon', 'Qureshi'] },
    arabic: { label: 'Arabic',
      old: { m: ['Mahmoud', 'Abdullah', 'Khalil', 'Fuad', 'Hassan', 'Rashid', 'Mustafa', 'Salim'], f: ['Fatima', 'Zainab', 'Amina', 'Samira', 'Najla', 'Wafa', 'Huda', 'Layla'] },
      new: { m: ['Omar', 'Karim', 'Yusuf', 'Rami', 'Tariq', 'Adam', 'Bilal', 'Sami'], f: ['Nadia', 'Rania', 'Yasmin', 'Dina', 'Lina', 'Maya', 'Noor', 'Sara'] },
      sur: ['Haddad', 'Khoury', 'Nasser', 'Saleh', 'Mansour', 'Darwish', 'Aziz', 'Farah', 'Hamdan', 'Shalabi'] },
    french: { label: 'French',
      old: { m: ['Lucien', 'Armand', 'Gaston', 'Émile', 'Marcel', 'Henri', 'Achille', 'Raoul', 'Théophile', 'Jules'],
             f: ['Odette', 'Simone', 'Madeleine', 'Germaine', 'Yvonne', 'Colette', 'Marguerite', 'Héloïse', 'Lucienne', 'Solange'] },
      new: { m: ['Julien', 'Mathieu', 'Thomas', 'Antoine', 'Hugo', 'Théo', 'Maxime', 'Remy', 'Bastien', 'Luc'],
             f: ['Camille', 'Chloé', 'Manon', 'Léa', 'Élodie', 'Inès', 'Margaux', 'Céline', 'Amélie', 'Juliette'] },
      sur: ['Moreau', 'Lefèvre', 'Boucher', 'Thibodeaux', 'Fontaine', 'Rousseau', 'Leclerc', 'Delacroix', 'Girard', 'Arceneaux', 'Benoit', 'Lambert'] },
    greek: { label: 'Greek',
      old: { m: ['Konstantinos', 'Dimitrios', 'Spyros', 'Panagiotis', 'Vasilis', 'Stavros'], f: ['Eleni', 'Vasiliki', 'Despina', 'Kalliope', 'Stavroula', 'Fotini'] },
      new: { m: ['Nikos', 'Alex', 'Yannis', 'Christos', 'Kostas', 'Theo'], f: ['Sofia', 'Katerina', 'Ioanna', 'Zoe', 'Alexandra', 'Daphne'] },
      sur: ['Papadopoulos', 'Kostas', 'Demetriou', 'Karras', 'Vlahos', 'Alexiou', 'Galanis', 'Mavros'] },
    west_african: { label: 'West African',
      old: { m: ['Kwame', 'Kofi', 'Babatunde', 'Olusegun', 'Chukwuemeka', 'Mamadou'], f: ['Ama', 'Abena', 'Folasade', 'Ngozi', 'Adwoa', 'Fatoumata'] },
      new: { m: ['Tunde', 'Chidi', 'Kojo', 'Emeka', 'Seun', 'Ibrahim'], f: ['Chiamaka', 'Adaeze', 'Ifeoma', 'Akosua', 'Zainab', 'Temi'] },
      sur: ['Okafor', 'Mensah', 'Adeyemi', 'Diallo', 'Okonkwo', 'Asante', 'Balogun', 'Traoré', 'Nwosu', 'Owusu'] },
  };
  const HERITAGES = Object.keys(NAMES);
  // Old-name share by the setting's year
  function oldShare(year) {
    const y = parseInt(year, 10);
    if (!Number.isFinite(y)) return 0.35;
    if (y < 1930) return 0.95;
    if (y < 1960) return 0.8;
    if (y < 1985) return 0.5;
    if (y < 2005) return 0.35;
    return 0.2;
  }
  function personName(rng, { heritage = 'mixed', year } = {}) {
    const h = NAMES[heritage] ? heritage : pick(rng, HERITAGES);
    const N = NAMES[h], g = chance(rng, 0.5) ? 'm' : 'f';
    const first = pick(rng, (chance(rng, oldShare(year)) ? N.old : N.new)[g]);
    // Now and then a surname from another heritage: cities mix
    const sur = pick(rng, (heritage === 'mixed' && chance(rng, 0.15) ? NAMES[pick(rng, HERITAGES)] : N).sur);
    return { name: `${first} ${sur}`, heritage: h, gender: g };
  }

  // ── NPC roles by game line ─────────────────────────────────────────────────
  // Roles inside the line's own society first, then the mortals who orbit it.
  const ROLES = {
    vampire: ['Harpy', 'Keeper of Elysium', 'Sheriff’s hound', 'Scourge', 'Primogen’s fixer', 'Neonate with ambitions', 'Ghoul retainer', 'Anarch agitator',
      'Autarkis who keeps to herself', 'Herald of the court', 'Sabbat infiltrator', 'Blood doll', 'Haven landlord who asks no questions', 'Night-shift blood bank clerk'],
    mage: ['Tradition mentor', 'Chantry warden', 'Node guardian', 'Orphan hedge-wizard', 'Technocratic field agent', 'Sleepwalker research assistant', 'Hollow One scene fixer',
      'Acolyte of a local cabal', 'Consor who keeps the books', 'Reality-deviant artist', 'Collector of Wonders', 'Disillusioned Progenitor', 'Street-corner prophet', 'Antiquarian bookseller'],
    werewolf: ['Kinfolk mechanic', 'Caern warder', 'Elder Galliard', 'Young Ragabash', 'Bone Gnawer scout', 'Pentex middle manager', 'Fomori enforcer', 'Park ranger who has seen things',
      'Glass Walker sysadmin', 'Kinfolk matriarch', 'Wildlife rehabilitator', 'Lost cub', 'Spirit-talker', 'Logging foreman'],
    changeling: ['Commoner freeholder', 'Sidhe knight errant', 'Enchanted human', 'Pooka storyteller', 'Redcap bouncer', 'Kithain scholar', 'Dauntain who hunts dreams',
      'Satyr musician', 'Boggan innkeeper', 'Nocker tinkerer', 'Changeling child', 'Unaware dreamer with real Glamour', 'Toy-shop owner', 'Retired stage actor'],
    wraith: ['Hierarchy Legionnaire', 'Renegade smuggler', 'Heretic preacher', 'Haunt keeper', 'Medium who hears too much', 'Restless child shade', 'Artificer in a dead foundry',
      'Grieving widow', 'Ferryman’s messenger', 'Spectre-touched drifter', 'Funeral director', 'Hospice nurse', 'Ghost-tour guide', 'Coroner'],
    hunter: ['Cell leader', 'Newly imbued nurse', 'Veteran of too many nights', 'Arcanum researcher', 'Society of Leopold priest', 'Off-the-books cop', 'Conspiracy blogger',
      'Survivor who will not talk', 'Bounty hunter', 'Federal liaison', 'Night-shift EMT', 'Gun-shop owner', 'Monster’s former thrall', 'Local historian'],
    mortal: ['Homicide detective', 'Crime reporter', 'City councillor', 'Fence', 'ER doctor', 'Parish priest', 'Union boss', 'Bartender', 'Private investigator', 'Professor of folklore',
      'Landlord', 'Pawnbroker', 'Social worker', 'Ward boss', 'Tattoo artist', 'Cab driver', 'Defence lawyer', 'Radio host'],
  };

  // Things that only exist from a given year: left out of older settings
  const SINCE = {
    'Glass Walker sysadmin': 1980, 'Conspiracy blogger': 2000, 'Sleepwalker research assistant': 1950, 'Night-shift blood bank clerk': 1940,
    'Night-shift EMT': 1970, 'Federal liaison': 1935, 'Radio host': 1925, 'Pentex middle manager': 1950, 'Ghost-tour guide': 1970, 'Tattoo artist': 1900,
    'Laundromat': 1950, 'Radio station': 1922, 'Nightclub': 1925, 'Diner': 1925,
    'above a 24-hour laundromat': 1960, 'in the shadow of the expressway': 1955, 'in a strip mall at the edge of the city': 1960,
    'on the top floor of a half-empty office tower': 1930, 'in a greenhouse on a hospital roof': 1920, 'on an island of streetlights in a dark industrial park': 1950,
  };
  const yearOf = year => { const y = parseInt(year, 10); return Number.isFinite(y) ? y : null; };
  const inEra = (list, year) => { const y = yearOf(year); const out = y == null ? list : list.filter(x => !SINCE[x] || SINCE[x] <= y); return out.length ? out : list; };

  // Manner (what players notice) and hooks (what the Storyteller knows).
  // {faction} is a faction in the city, {rival} another, {place} a place.
  const MANNER = ['Speaks softly and never sits with their back to a door.', 'Laughs too loudly and remembers everyone’s name.', 'Impeccably dressed, a decade out of date.',
    'Chain-smokes and answers questions with questions.', 'Kind to strangers, cruel to friends.', 'Always eating; never seems to finish.', 'Collects favours the way others collect stamps.',
    'Quotes scripture, wrongly.', 'Nervous hands, steady eyes.', 'Charming until crossed, then very still.', 'Talks to someone who is not there.', 'Overly polite; it reads as a threat.',
    'Wears a ring that does not fit.', 'Has a scar they lie about, differently each time.', 'Never gives the same phone number twice.', 'Owns one good suit and wears it to everything.',
    'Bored by everything except one subject.', 'Smells faintly of incense and motor oil.', 'Writes everything down in a small red notebook.', 'Calls everyone “friend”, means none of it.'];
  const HOOKS = ['Owes {faction} a debt they cannot repay.', 'Secretly reports to {rival}.', 'Knows a way into {place} that nobody else does.', 'Wants out of {faction} and needs someone to help.',
    'Is being blackmailed over something they did ten years ago.', 'Has a sibling who vanished near {place}.', 'Is the only witness to something {faction} wants buried.',
    'Is playing {faction} and {rival} against each other.', 'Is far older than they look, and slipping.', 'Has stolen something small that {faction} badly wants back.',
    'Was promised {place} and has not forgotten.', 'Is dying and has decided to settle accounts.', 'Keeps a ledger of every favour {faction} owes.', 'Has started to dream of things that later happen.',
    'Was replaced once; nobody noticed.', 'Is in love with someone in {rival}.', 'Sells information to whoever asks, including the PCs’ enemies.', 'Hides a fugitive in the basement.',
    'Believes the PCs wronged them; they did not, but someone made it look that way.', 'Is the last person who saw {faction}’s founder.'];

  function fill(rng, s, ctx) {
    return s
      .replace(/\{faction\}/g, () => ctx.faction?.name || 'a powerful patron')
      .replace(/\{rival\}/g, () => ctx.rival?.name || 'their rivals')
      .replace(/\{place\}/g, () => ctx.place?.name || 'the old stockyards');
  }
  // A faction of the line if there is one, else any
  function tieFor(rng, line, factions) {
    const fs = (factions || []).filter(f => !f.archived);
    const own = fs.filter(f => f.line === line);
    return own.length ? pick(rng, own) : fs.length && chance(rng, 0.6) ? pick(rng, fs) : null;
  }

  function npc({ line = 'mortal', factions = [], places = [], year, heritage = 'mixed', rng = Math.random } = {}) {
    const ln = ROLES[line] ? line : 'mortal';
    const faction = tieFor(rng, ln, factions);
    const others = (factions || []).filter(f => !f.archived && f !== faction);
    const rival = others.length ? pick(rng, others) : null;
    const place = (places || []).length ? pick(rng, places) : null;
    const role = pick(rng, inEra(ROLES[ln], year));
    let hook = pick(rng, HOOKS);
    // A hook that names a rival or place needs one, or another is drawn
    for (let i = 0; i < 6 && ((/\{rival\}/.test(hook) && !rival) || (/\{place\}/.test(hook) && !place) || (/\{faction\}/.test(hook) && !faction)); i++) hook = pick(rng, HOOKS);
    const p = personName(rng, { heritage, year });
    return { name: p.name, line: ln, role, faction_id: faction ? faction.id : null,
      public_text: pick(rng, MANNER), notes: fill(rng, hook, { faction, rival, place }) };
  }

  // ── Places ─────────────────────────────────────────────────────────────────
  // A kind of place for the line (from the sourcebook place types, or a mortal
  // one), a name, where it is, and something wrong with it.
  const MORTAL_KINDS = ['Bar', 'Diner', 'Nightclub', 'Church', 'Hospital', 'Precinct house', 'Warehouse', 'Hotel', 'Pawn shop', 'Union hall', 'Cemetery', 'Library',
    'Boxing gym', 'Radio station', 'Laundromat', 'Train yard', 'Theatre', 'Museum'];
  const ADJ = ['Black', 'Silver', 'Crooked', 'Drowned', 'Rusted', 'Velvet', 'Hollow', 'Lantern', 'Iron', 'Painted', 'Broken', 'Gilded', 'Quiet', 'Red', 'Last', 'Seventh', 'Blue', 'Lucky'];
  const NOUN = ['Lantern', 'Crown', 'Anchor', 'Rook', 'Bell', 'Saint', 'Hound', 'Gate', 'Mirror', 'Wheel', 'Raven', 'Key', 'Harbour', 'Orchid', 'Star', 'Clock', 'Fox', 'Tower'];
  const STREET = ['Water Street', 'Mill Road', 'Canal Street', 'Foundry Lane', 'Market Street', 'Railroad Avenue', 'Elm Street', 'Grand Avenue', 'Front Street', 'Ashland Avenue',
    'Wharf Road', 'Chapel Street', 'Furnace Street', 'Harbor Road', 'Union Street', 'Bridge Street'];
  const WHERE = ['on the waterfront past the grain elevators', 'under the elevated tracks', 'behind a shuttered cinema', 'in a converted bank with its vault intact', 'above a 24-hour laundromat',
    'at the end of a dead-end street the maps get wrong', 'in the basement of a parish hall', 'on the top floor of a half-empty office tower', 'in a former meatpacking plant',
    'beside the river where the old ferry landed', 'in a row house that has changed hands nine times', 'in the shadow of the expressway', 'in a greenhouse on a hospital roof',
    'on an island of streetlights in a dark industrial park', 'in the old Masonic temple downtown', 'in a strip mall at the edge of the city'];
  const TROUBLE = ['The owner is selling, and three buyers have come forward.', 'Something lives in the walls and has started to answer back.', 'The police have begun watching it.',
    'It was built on something older, and the old thing is waking.', 'Every lease signed here has ended badly.', 'A city development plan puts it under a new road.',
    'Someone keeps leaving offerings at the door.', 'The regulars are disappearing, one a month.', 'It is far busier than it should be, and no one can say why.',
    'A fire last winter left one room nobody will enter.', 'The building’s deeds name someone dead for a century.', 'Two factions both believe they hold it.'];

  function placeName(rng, kind, { heritage = 'mixed', year } = {}) {
    const r = rng();
    if (r < 0.4) return `The ${pick(rng, ADJ)} ${pick(rng, NOUN)}`;
    if (r < 0.7) return `${personName(rng, { heritage, year }).name.split(' ').slice(-1)[0]}’s`;
    return `${kind} on ${pick(rng, STREET)}`;
  }
  // Place types worth suggesting: the line's, without the set pieces tied to one
  // real place, and without a bracketed example
  // Whole districts, territories and otherworlds are not one building to name
  const NOT_A_BUILDING = new Set(['hunting-area-bohemian', 'hunting-area-downtown', 'hunting-area-warehouse', 'hunting-area-suburb', 'hunting-area-patrolled',
    'domain', 'barony', 'no-mans-land', 'symbol-site', 'pack-turf', 'diocese', 'pack-territory', 'periphery', 'glen', 'caern-type', 'kin-preserve',
    'horizon-realm', 'ghost-realm', 'paradox-realm', 'shade-realm', 'digital-web-sector', 'reality-zone', 'horizon-construct', 'labyrinth',
    'glade', 'trod', 'rath', 'domain', 'byway', 'necropolis', 'nihil', 'thrall-market', 'renegade-camp', 'chinatown', 'assessor-state', 'relic-ground', 'danger-zone-city']);
  function placeTypes(types, line, skip) {
    return (types || []).filter(t => t.line === line && !NOT_A_BUILDING.has(t.id) && !(skip && skip.has(t.id)))
      .map(t => ({ ...t, name: t.name.replace(/\s*\((?:e\.g\.[^)]*|[^)]*)\)\s*$/i, '').trim() }));
  }
  function place({ line = 'mortal', factions = [], types = [], skip = null, year, heritage = 'mixed', rng = Math.random } = {}) {
    const ts = placeTypes(types, line, skip);
    const t = ts.length && chance(rng, 0.8) ? pick(rng, ts) : null;
    const kinds = inEra(MORTAL_KINDS, year);
    const kind = t ? t.name : pick(rng, kinds);
    // The building it hides in: a sourcebook kind is a function, not a building
    const front = t ? pick(rng, kinds) : kind;
    const holder = tieFor(rng, line, factions);
    // "Tremere Chantry" keeps its capitals; "Night parish" reads "a night parish"
    const k = /\s[A-Z]/.test(kind) ? kind : kind.charAt(0).toLowerCase() + kind.slice(1);
    return { name: placeName(rng, front, { heritage, year }), line: ROLES[line] ? line : 'mortal', kind,
      controller_id: holder && chance(rng, 0.7) ? holder.id : null,
      description: `${/^[aeiou]/i.test(k) ? 'An' : 'A'} ${k} ${pick(rng, inEra(WHERE, year))}.`,
      notes: pick(rng, TROUBLE) };
  }

  // A small seeded generator for tests (mulberry32)
  function seeded(seed) {
    let a = seed >>> 0;
    return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  const api = { NAMES, HERITAGES, ROLES, MANNER, HOOKS, MORTAL_KINDS, WHERE, SINCE, oldShare, personName, npc, place, placeTypes, seeded };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SettingGen = api;
})(typeof window !== 'undefined' ? window : globalThis);
