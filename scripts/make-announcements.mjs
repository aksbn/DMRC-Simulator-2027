// Records the on-board announcements with this Mac's built-in Hindi and Indian English voices (macOS only).
// Wording follows the pattern used on Delhi Metro trains; the voices are generic system voices, not DMRC's announcers.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runnerImport } from 'vite';

const { module: { STATIONS } } = await runnerImport('./src/route/yellowLine.ts');
const OUT = 'public/audio', HI = 'Lekha', EN = 'Tara';
const LINE_HI = {
  'Magenta Line': 'मजेंटा लाइन', 'Pink Line': 'पिंक लाइन', 'Red Line and the Violet Line': 'रेड लाइन और वायलेट लाइन', 'Airport Express Line': 'एयरपोर्ट एक्सप्रेस लाइन',
  'Blue Line': 'ब्लू लाइन', 'Violet Line': 'वायलेट लाइन', 'Rapid Metro': 'रैपिड मेट्रो',
};
const SAY_EN = { AIIMS: 'Aims', 'Dilli Haat - INA': 'Dilli Haat, I. N. A.', 'IFFCO Chowk': 'Iffco Chowk', 'MG Road': 'M. G. Road', 'Rohini Sector 18, 19': 'Rohini Sector eighteen, nineteen' };
const SAY_HI = { 'Rohini Sector 18, 19': 'रोहिणी सेक्टर अठारह, उन्नीस', 'Dilli Haat - INA': 'दिल्ली हाट, आई एन ए', 'MG Road': 'एम जी रोड' };

// What riders can change to, as the train says it. Indian Railways stations are named with their metro stops.
const CHANGE = {
  'Chandni Chowk': ['भारतीय रेलवे के पुरानी दिल्ली स्टेशन', 'the Old Delhi station of the Indian Railways'],
  'New Delhi': ['भारतीय रेलवे के नई दिल्ली स्टेशन, और एयरपोर्ट एक्सप्रेस लाइन', 'the New Delhi station of the Indian Railways, and the Airport Express Line'],
};

/*
 * The order follows recordings of the real line: Hindi first, then English. After leaving, the next station and
 * often a short public message; on arrival the station, any change of line, the door side and the gap; the station's
 * name again while the doors are open; and a warning before they close.
 */
const clips = [];
STATIONS.forEach((s, i) => {
  const en = SAY_EN[s.name] ?? s.name, hi = SAY_HI[s.name] ?? s.hindi;
  const side = s.doors === 'left' ? ['बाईं', 'left'] : ['दाईं', 'right'];
  const id = String(i + 1).padStart(2, '0'), [toHi, toEn] = CHANGE[s.name] ?? (s.interchange ? [LINE_HI[s.interchange], `the ${s.interchange.replace(/^the /i, '')}`] : []);
  clips.push(
    [`${id}-next-hi`, HI, `अगला स्टेशन, ${hi} है।`],
    [`${id}-next-en`, EN, `Next station is, ${en}.`],
    [`${id}-here-hi`, HI, `यह स्टेशन, ${hi} है।${toHi ? ` कृपया यहाँ, ${toHi} के लिए बदलें।` : ''} दरवाज़े ${side[0]} तरफ़ खुलेंगे। प्लेटफ़ॉर्म और ट्रेन के बीच की दूरी का ध्यान रखें।`],
    [`${id}-here-en`, EN, `This station is, ${en}.${toEn ? ` Please change here for ${toEn}.` : ''} Doors will open on the ${side[1]}. Please mind the gap between the platform and the train.`],
    [`${id}-name-hi`, HI, `${hi}। ${hi}।`],
    [`${id}-for-hi`, HI, `यह ट्रेन, ${hi} तक जाएगी।`],
    [`${id}-for-en`, EN, `This train is bound for ${en}.`],
  );
});
clips.push(
  ['last-hi', HI, 'यह इस ट्रेन का अंतिम स्टेशन है। कृपया ट्रेन से उतर जाएँ।'],
  ['last-en', EN, 'This is the last station. Please leave the train.'],
  ['doors-hi', HI, 'कृपया दरवाज़ों से हटकर खड़े हों।'],
  ['doors-en', EN, 'Please stand away from the doors.'],
);
// Public messages heard between stations, in our own words. No companies are named.
const MESSAGES = {
  tickets: ['यात्री मोबाइल ऐप से भी क्यू आर टिकट बुक कर सकते हैं।', 'Passengers can also book Q R tickets on a mobile app.'],
  card: ['कतार से बचने के लिए, स्मार्ट कार्ड का उपयोग करें।', 'Use a smart card, and skip the queue.'],
  ladies: ['चलने की दिशा में पहला कोच, महिलाओं के लिए आरक्षित है। पुरुष यात्री इसमें प्रवेश न करें।', 'The first coach in the moving direction is reserved for ladies. Male passengers should not enter it.'],
  conduct: ['मेट्रो परिसर में अशोभनीय व्यवहार करना, दंडनीय अपराध है।', 'Indecent behaviour on metro premises is a punishable offence.'],
  alcohol: ['नशे की हालत में, मेट्रो में यात्रा न करें।', 'Please do not travel on the metro when intoxicated.'],
  alarm: ['यदि कोई व्यक्ति या वस्तु दरवाज़ों में फँस जाए, तो आपातकालीन अलार्म बटन दबाएँ।', 'If a person or an object is caught in the doors, press the emergency alarm button.'],
  bags: ['किसी भी लावारिस वस्तु को न छुएँ। इसकी सूचना, तुरंत मेट्रो कर्मचारियों को दें।', 'Do not touch any unattended object. Inform metro staff at once.'],
  seats: ['कृपया आरक्षित सीटें, बुज़ुर्गों, दिव्यांगों और गर्भवती महिलाओं के लिए छोड़ दें।', 'Please leave the reserved seats for senior citizens, differently abled passengers, and expectant mothers.'],
  dengue: ['डेंगू से बचाव के लिए, घर के आसपास पानी जमा न होने दें।', 'To prevent dengue, do not let water collect around your home.'],
  feeder: ['कई स्टेशनों के बाहर, फीडर बस सेवा उपलब्ध है।', 'Feeder buses are available outside many stations.'],
  updates: ['ताज़ा जानकारी के लिए, हमें सोशल मीडिया पर फ़ॉलो करें।', 'For the latest updates, follow us on social media.'],
  floor: ['कृपया ट्रेन के फ़र्श पर न बैठें, और दरवाज़ों का सहारा न लें।', 'Please do not sit on the floor of the train, or lean on the doors.'],
  clean: ['कृपया मेट्रो को साफ़ रखें। ट्रेन में खाना पीना मना है।', 'Please keep the metro clean. Eating and drinking on the train is not allowed.'],
};
for (const [name, [hi, en]] of Object.entries(MESSAGES)) clips.push([`msg-${name}-hi`, HI, hi], [`msg-${name}-en`, EN, en]);

const work = mkdtempSync(join(tmpdir(), 'announce-')), seconds = {};
try {
  for (const f of readdirSync(OUT).filter((f) => f.endsWith('.m4a'))) rmSync(join(OUT, f));
  for (const [name, voice, text] of clips) {
    const raw = join(work, `${name}.aiff`);
    execFileSync('say', ['-v', voice, '-r', voice === HI ? '160' : '165', '-o', raw, text]);
    execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac@22050', '-c', '1', '-b', '32000', raw, join(OUT, `${name}.m4a`)]);
    seconds[name] = +/estimated duration: ([\d.]+)/.exec(execFileSync('afinfo', [raw], { encoding: 'utf8' }))[1].slice(0, 5);
  }
} finally { rmSync(work, { recursive: true, force: true }); }
// How long each clip lasts, so the game can tell what fits before the next stop.
writeFileSync('src/audio/clips.json', `${JSON.stringify(seconds)}\n`);
const files = readdirSync(OUT).filter((f) => f.endsWith('.m4a'));
console.log(files.length, 'clips,', (files.reduce((t, f) => t + statSync(join(OUT, f)).size, 0) / 1e6).toFixed(1), 'MB');
