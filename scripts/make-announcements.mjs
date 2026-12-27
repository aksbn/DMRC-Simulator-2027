// Records the on-board announcements with this Mac's built-in Hindi and Indian English voices (macOS only).
// Wording follows the pattern used on Delhi Metro trains; the voices are generic system voices, not DMRC's announcers.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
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

const clips = [];
STATIONS.forEach((s, i) => {
  const en = SAY_EN[s.name] ?? s.name, hi = SAY_HI[s.name] ?? s.hindi;
  const side = s.doors === 'left' ? ['बायीं', 'left'] : ['दायीं', 'right'];
  const id = String(i + 1).padStart(2, '0');
  clips.push(
    [`${id}-next-hi`, HI, `अगला स्टेशन, ${hi} है। दरवाज़े ${side[0]} तरफ़ खुलेंगे।`],
    [`${id}-next-en`, EN, `Next station is, ${en}. Doors will open on the ${side[1]}. Please mind the gap.`],
    [`${id}-here-hi`, HI, `यह ${hi} स्टेशन है।${s.interchange ? ` ${LINE_HI[s.interchange]} के लिए, यहाँ बदलें।` : ''} कृपया दूरी का ध्यान रखें।`],
    [`${id}-here-en`, EN, `This is ${en}.${s.interchange ? ` Change here for the ${s.interchange}.` : ''}`],
    [`${id}-for-hi`, HI, `यह ट्रेन, ${hi} तक जाएगी।`],
    [`${id}-for-en`, EN, `This train will terminate at ${en}.`],
  );
});
clips.push(
  ['last-hi', HI, 'यह इस ट्रेन का अंतिम स्टेशन है। कृपया ट्रेन खाली कर दें।'],
  ['last-en', EN, 'This is the last station for this train. Please leave the train.'],
  ['doors-hi', HI, 'कृपया दरवाज़ों से हटकर खड़े हों।'],
  ['doors-en', EN, 'Please stand clear of the doors.'],
);

const work = mkdtempSync(join(tmpdir(), 'announce-'));
try {
  for (const f of readdirSync(OUT).filter((f) => f.endsWith('.m4a'))) rmSync(join(OUT, f));
  for (const [name, voice, text] of clips) {
    const raw = join(work, `${name}.aiff`);
    execFileSync('say', ['-v', voice, '-r', voice === HI ? '160' : '165', '-o', raw, text]);
    execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac@22050', '-c', '1', '-b', '32000', raw, join(OUT, `${name}.m4a`)]);
  }
} finally { rmSync(work, { recursive: true, force: true }); }
const files = readdirSync(OUT).filter((f) => f.endsWith('.m4a'));
console.log(files.length, 'clips,', (files.reduce((t, f) => t + statSync(join(OUT, f)).size, 0) / 1e6).toFixed(1), 'MB');
