// Placement guide: maps the SDK's validation code to the three lights shown
// before calibration. The SDK reports one problem at a time, so while one light
// is red the others stay unknown ('wait') rather than green.
const BAD = {
  chest: [1, 2, 3, 4, 7, 13, 14, 15, 16, 17], // face and chest framing
  light: [5, 6],
  still: [12],
};

export const READY_MS = 1500; // the code must stay OK this long

export function lights(code) {
  const out = {};
  for (const k of Object.keys(BAD)) out[k] = code === 0 ? 'ok' : BAD[k].includes(code) ? 'bad' : 'wait';
  return out;
}
