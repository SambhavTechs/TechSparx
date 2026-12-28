// Copies the expression on your own face through the webcam. The pictures are looked at on this computer and are never
// saved or sent anywhere; only the names and strengths of expressions come out. The reader is downloaded (about 15 MB)
// the first time it is switched on, from two public file servers.

const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/', MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// "browDownLeft" there is "browDown_L" here; one name for both sides moves both.
export function cameraNames(names) {
  const book = {}; for (const n of names) { const other = n.replace(/_L$/, 'Left').replace(/_R$/, 'Right'); (book[other] ??= []).push(n); if (/_[LR]$/.test(n)) (book[n.slice(0, -2)] ??= []).push(n); }
  return book;
}

// names: the expressions this face has. onFace gets a Float32Array in that order, or null when no face is in view.
export async function startFaceCamera(names, onFace) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use a camera here.');
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false }); } catch (e) { throw new Error(e.name === 'NotAllowedError' ? 'The camera was not allowed. You can allow it beside the address bar.' : 'No camera was found.', { cause: e }); }
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream }); let reader = null, on = true, timer = 0, seen = -1;
  const stop = () => { on = false; clearTimeout(timer); for (const t of stream.getTracks()) t.stop(); video.srcObject = null; reader?.close(); reader = null; };
  try {
    const { FaceLandmarker, FilesetResolver } = await import(`${LIB}vision_bundle.mjs`), files = await FilesetResolver.forVisionTasks(`${LIB}wasm`), open = (delegate) => FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true });
    try { reader = await open('GPU'); } catch { reader = await open('CPU'); }
    await video.play();
  } catch (e) { stop(); throw new Error('The face reader could not be downloaded. Check your connection and try again.', { cause: e }); }
  const book = cameraNames(names), place = new Map(names.map((n, i) => [n, i])), out = new Float32Array(names.length);
  const look = () => {                                            // up to 30 times a second, apart from the picture's own beat
    if (!on) return;
    if (video.readyState >= 2 && video.currentTime !== seen) {
      seen = video.currentTime; const face = reader.detectForVideo(video, performance.now()).faceBlendshapes?.[0];
      if (face) { for (const { categoryName, score } of face.categories) for (const n of book[categoryName] ?? []) out[place.get(n)] = score; onFace(out); } else onFace(null);
    }
    timer = setTimeout(look, 33);
  };
  look();
  return stop;
}
