import { STATIONS } from '../route/yellowLine';
import type { CabSystems } from '../sim/cab-systems';
import type { Sim } from '../sim/sim';

const DOOR_KEY = { left: 'Q', right: 'E' } as const;

/** The one most useful thing to tell the driver now. */
export function hint(sim: Sim, notch: number, sys: CabSystems, sky = { rain: 0, wet: 0 }): string {
  const s = STATIONS[sim.station], v = sim.train.speedKmh, d = sim.toMarker;
  if (sim.finished) return '';
  if (sys.vigilance === 'alert') return 'Vigilance alarm: press B or the yellow button now, or the train will stop.';
  if (!sys.key) return 'The cab is off. Turn the master key with K.';
  if (sim.atp.state === 'intervention') return 'Too fast. The train is braking for you: move the lever to brake.';
  if (sim.train.emergency) return sim.train.stopped ? 'Emergency brake is on. Move the lever to brake (S), then reset it with R.' : 'Emergency brake applied.';
  if (sim.atp.state === 'warning') return 'Over the permitted speed. Brake now (S).';
  if (sim.serving) {
    if (sim.dwell > 0) return `Passengers are boarding. Doors can close in ${Math.ceil(sim.dwell)} s.`;
    return sim.doors.closed ? 'Doors closed.' : sim.doors.state === 'closing' ? 'Doors closing.' : 'Close the doors with C.';
  }
  if (sim.train.stopped) {
    if (sys.parking) return 'Release the parking brake with J.';
    if (sys.mode === 'ATO' && !sys.atoBlocked) return 'ATO is ready. Press G to start.';
    if (sim.platformSide) return `Stopped at the marker. Open the ${s.doors} doors with ${DOOR_KEY[s.doors]}.`;
    if (d < -3) return sim.train.reverser === 'R' ? 'Ease back to the marker with a little power (W).' : 'Past the marker. Press F until the reverser shows R, then ease back.';
    if (sim.train.reverser !== 'F') return 'Set the reverser to F with the F key.';
    if (sim.heldByTraffic && sim.authority - sim.train.s < 40) return 'Held by the train in front. Wait here.';
    return d < 40 ? `Stopped ${d.toFixed(0)} m short. Add a little power (W) and creep forward.` : 'Clear to go. Add power with W.';
  }
  if (sys.mode === 'ATO') return sys.atoRunning ? '' : 'ATO is waiting.';
  const target = sim.atp.view.target;
  if (sky.rain > 0.5 && !sys.wiper) return 'Rain on the windscreen. Press I for the wiper.';
  // Distance needed at an easy 0.6 m/s², plus two seconds to react; more on wet rails.
  const need = (sim.train.v * sim.train.v) / (1.2 * (1 - 0.16 * sky.wet)) + sim.train.v * 2;
  if (d < need) return d < 25 ? `${d.toFixed(1)} m to the marker. Ease off to Brake 1 or 2 just before you stop.` : `Brake for ${s.name}. Aim for Brake 4 and adjust.`;
  if (target && target.speed > 0 && target.speed * 3.6 < v) return `Slow to ${Math.round(target.speed * 3.6)} km/h within ${Math.round(target.distance)} m.`;
  if (sim.heldByTraffic) return 'Train ahead. Keep below the permitted speed.';
  const p = sim.atp.view.permitted * 3.6;
  if (notch > 0 && v > p - 6) return 'Close to the permitted speed. Go to neutral and coast (Space).';
  if (notch < 0 && v < p - 12) return 'Release the brake to keep time.';
  return '';
}
