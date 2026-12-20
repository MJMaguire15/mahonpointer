const heatmapAnchors = [
  { degrees: 0, rgb: [253, 231, 37] },
  { degrees: 30, rgb: [144, 215, 67] },
  { degrees: 60, rgb: [53, 183, 121] },
  { degrees: 90, rgb: [33, 145, 140] },
  { degrees: 120, rgb: [49, 104, 142] },
  { degrees: 150, rgb: [68, 57, 131] },
  { degrees: 180, rgb: [68, 1, 84] },
];

const root = document.documentElement;
const arrivalSoundFiles = [
  "./assets/audio/New Recording 26.m4a",
  "./assets/audio/New Recording 27.m4a",
  "./assets/audio/New Recording 28.m4a",
  "./assets/audio/New Recording 29.m4a",
  "./assets/audio/New Recording 30.m4a",
  "./assets/audio/New Recording 31.m4a",
];
let audioContext = null;
let arrivalSoundBuffers = [];
let nextSoundIndex = 0;
let pendingArrivalSound = false;
let isAligned = false;
let compassStarted = false;
let currentLocation = null;
let phoneHeading = null;

const targetLocation = {
  latitude: 51.886531,
  longitude: -8.39658,
};

async function initialiseAudio() {
  try {
    const AudioContextClass =
      window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) {
      console.error("Web Audio API not supported");
      return;
    }

    if (!audioContext) {
      audioContext = new AudioContextClass();
    }

    // Unlock audio directly from the user's button press.
    await audioContext.resume();

    // Load and decode all six recordings.
    const buffers = await Promise.all(
      arrivalSoundFiles.map(async (source) => {
        const response = await fetch(source);

        if (!response.ok) {
          throw new Error(`Could not load ${source}`);
        }

        return await audioContext.decodeAudioData(
          await response.arrayBuffer()
        );
      })
    );

    arrivalSoundBuffers = buffers;

    console.log("All arrival sounds loaded");

    if (pendingArrivalSound) {
      pendingArrivalSound = false;
      playNextArrivalSound();
    }

  } catch (error) {
    console.error("Audio initialisation failed:", error);
  }
}

function playNextArrivalSound() {
  if (!audioContext || arrivalSoundBuffers.length === 0) {
    pendingArrivalSound = true;
    return;
  }

  if (audioContext.state !== "running") {
    pendingArrivalSound = true;
    return;
  }

  const buffer = arrivalSoundBuffers[nextSoundIndex];

  nextSoundIndex = (nextSoundIndex + 1) % arrivalSoundBuffers.length;

  const source = audioContext.createBufferSource();
  source.buffer = buffer;
  source.connect(audioContext.destination);
  source.start(0);
}

const heatmapStops = Array.from({ length: 37 }, (_, index) => {
  const degrees = index * 5;
  const lowerIndex = Math.min(Math.floor(degrees / 30), heatmapAnchors.length - 1);
  const lower = heatmapAnchors[lowerIndex];
  const upper = heatmapAnchors[Math.min(lowerIndex + 1, heatmapAnchors.length - 1)];
  const blend = upper.degrees === lower.degrees
    ? 0
    : (degrees - lower.degrees) / (upper.degrees - lower.degrees);

  return {
    degrees,
    rgb: lower.rgb.map((channel, channelIndex) =>
      Math.round(channel + (upper.rgb[channelIndex] - channel) * blend),
    ),
  };
});

function colorForError(errorDegrees) {
  const clampedError = Math.min(errorDegrees, 180);
  const lower = Math.floor(clampedError / 5) * 5;
  const upper = Math.min(lower + 5, 180);
  const lowerStop = heatmapStops[lower / 5];
  const upperStop = heatmapStops[upper / 5];
  const blend = upper === lower ? 0 : (clampedError - lower) / (upper - lower);
  const channels = lowerStop.rgb.map((channel, index) =>
    Math.round(channel + (upperStop.rgb[index] - channel) * blend),
  );

  return `rgb(${channels.join(", ")})`;
}

function playNextArrivalSound() {
  if (!soundReady || arrivalSounds.length === 0) return;

  for (const sound of arrivalSounds) {
    sound.pause();
    sound.currentTime = 0;
  }

  const sound = arrivalSounds[nextSoundIndex];
  nextSoundIndex = (nextSoundIndex + 1) % arrivalSounds.length;
  sound.play().catch(() => {});
}

// Pass the shortest signed difference between target bearing and phone heading.
// The sensor step can call this whenever a new compass reading arrives.
window.setBearingError = (differenceDegrees) => {
  const numericDifference = Number(differenceDegrees);
  if (!Number.isFinite(numericDifference)) return;

  const wrappedDifference = ((numericDifference + 180) % 360 + 360) % 360 - 180;
  const absoluteError = Math.abs(wrappedDifference);
  root.style.setProperty("--pointer-rotation", `${wrappedDifference}deg`);
  root.style.setProperty("--background-color", colorForError(absoluteError));
  root.style.setProperty(
    "--portrait-opacity",
    String(Math.max(0, Math.min(1, (10 - absoluteError) / 10))),
  );

  if (!isAligned && absoluteError <= 3) {
    isAligned = true;
    playNextArrivalSound();
  } else if (isAligned && absoluteError > 5) {
    isAligned = false;
  }

  root.classList.toggle("is-celebrating", isAligned);
};

function normalizeBearing(degrees) {
  return ((degrees % 360) + 360) % 360;
}

function bearingToTarget(from, to) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const latitude1 = radians(from.latitude);
  const latitude2 = radians(to.latitude);
  const longitudeDifference = radians(to.longitude - from.longitude);
  const y = Math.sin(longitudeDifference) * Math.cos(latitude2);
  const x =
    Math.cos(latitude1) * Math.sin(latitude2) -
    Math.sin(latitude1) * Math.cos(latitude2) * Math.cos(longitudeDifference);

  return normalizeBearing((Math.atan2(y, x) * 180) / Math.PI);
}

function updateNavigation() {
  if (!currentLocation || phoneHeading === null) return;

  const targetBearing = bearingToTarget(currentLocation, targetLocation);
  window.setBearingError(targetBearing - phoneHeading);
}

function handleOrientation(event) {
  if (Number.isFinite(event.webkitCompassHeading)) {
    phoneHeading = normalizeBearing(event.webkitCompassHeading);
  } else if (event.absolute && Number.isFinite(event.alpha)) {
    const screenAngle = Number(window.screen.orientation?.angle ?? window.orientation ?? 0);
    phoneHeading = normalizeBearing(360 - event.alpha + screenAngle);
  } else {
    return;
  }

  updateNavigation();
}

function startCompass() {
  if (compassStarted) return;
  compassStarted = true;

  // Initialise audio while still inside the user's tap interaction.
  initialiseAudio();

  if (navigator.geolocation) {
    navigator.geolocation.watchPosition(
      (position) => {
        currentLocation = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        updateNavigation();
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
    );
  }

  const orientationEvent = window.DeviceOrientationEvent;
  if (!orientationEvent) return;

  let permission = Promise.resolve("granted");
  if (typeof orientationEvent.requestPermission === "function") {
    permission = orientationEvent.requestPermission(true).catch(() => "denied");
  }

  permission.then((result) => {
    if (result !== "granted") return;
    window.addEventListener("deviceorientation", handleOrientation, true);
    window.addEventListener("deviceorientationabsolute", handleOrientation, true);
  });
}

document.querySelector("#start-compass").addEventListener("click", startCompass, {
  once: true,
});
