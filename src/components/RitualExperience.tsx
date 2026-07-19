"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { HandLandmarker, NormalizedLandmark } from "@mediapipe/tasks-vision";
import RitualCanvas, { type RitualGesture, type RitualSignal } from "./RitualCanvas";

type TrackingMode = "requesting" | "live" | "silent" | "loading";

type TrailPoint = { x: number; y: number; time: number };

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

const STEPS = [
  { sigil: "壹", title: "展掌 · 聚炁", hint: "舒展五指，使外阵苏醒" },
  { sigil: "贰", title: "合印 · 锁文", hint: "拇指与食指相触" },
  { sigil: "叁", title: "引星 · 周天", hint: "食指引导，缓慢画圆" },
  { sigil: "肆", title: "握骨 · 叩门", hint: "收拢五指，完成召唤" },
];

const INITIAL_SIGNAL: RitualSignal = {
  gesture: "sleep",
  handVisible: 0,
  handX: 0.5,
  handY: 0.5,
  openness: 0.3,
  rotation: 0.12,
  energy: 7,
  lockLayer: 0,
  lockPulse: 0,
  mechanismPulse: 0,
  awakened: false,
  roarPulse: 0,
};

function distance(a: NormalizedLandmark, b: NormalizedLandmark) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.4);
}

function isFingerExtended(points: NormalizedLandmark[], tip: number, pip: number, mcp: number) {
  const wrist = points[0];
  return distance(points[tip], wrist) > distance(points[pip], wrist) * 1.08
    && distance(points[tip], points[mcp]) > distance(points[pip], points[mcp]) * 1.12;
}

function classifyGesture(points: NormalizedLandmark[]) {
  const palmSize = Math.max(distance(points[0], points[9]), 0.045);
  const thumbOpen = distance(points[4], points[5]) > palmSize * 0.58;
  const fingers = [
    isFingerExtended(points, 8, 6, 5),
    isFingerExtended(points, 12, 10, 9),
    isFingerExtended(points, 16, 14, 13),
    isFingerExtended(points, 20, 18, 17),
  ];
  const extendedCount = fingers.filter(Boolean).length + (thumbOpen ? 1 : 0);
  const pinchRatio = distance(points[4], points[8]) / palmSize;
  const fistRatio = ([8, 12, 16, 20] as const).reduce((sum, tip) => sum + distance(points[tip], points[0]) / palmSize, 0) / 4;

  let gesture: RitualGesture = "sleep";
  if (pinchRatio < 0.43) gesture = "pinch";
  else if (fingers[0] && !fingers[1] && !fingers[2] && !fingers[3]) gesture = "point";
  else if (extendedCount >= 4) gesture = "open";
  else if (extendedCount <= 1 && fistRatio < 1.55) gesture = "fist";

  return { gesture, extendedCount, palmSize, pinchRatio };
}

function hasDrawnCircle(trail: TrailPoint[]) {
  if (trail.length < 18) return false;
  const recent = trail.filter((point) => performance.now() - point.time < 2400);
  if (recent.length < 18) return false;
  let path = 0;
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (let index = 1; index < recent.length; index += 1) {
    path += Math.hypot(recent[index].x - recent[index - 1].x, recent[index].y - recent[index - 1].y);
    minX = Math.min(minX, recent[index].x);
    maxX = Math.max(maxX, recent[index].x);
    minY = Math.min(minY, recent[index].y);
    maxY = Math.max(maxY, recent[index].y);
  }
  const closure = Math.hypot(recent[0].x - recent.at(-1)!.x, recent[0].y - recent.at(-1)!.y);
  return path > 0.7 && maxX - minX > 0.12 && maxY - minY > 0.1 && closure < 0.14;
}

function gestureName(gesture: RitualGesture) {
  return {
    sleep: "阵法休眠",
    open: "展掌 · 聚炁",
    fist: "握骨 · 凝缩",
    point: "引星 · 旋阵",
    pinch: "合印 · 锁文",
    circle: "周天已成",
  }[gesture];
}

function createAudioEngine() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  const context = new AudioContextClass();
  const master = context.createGain();
  master.gain.value = 0.12;
  master.connect(context.destination);

  const humGain = context.createGain();
  humGain.gain.value = 0.025;
  humGain.connect(master);
  const hum = context.createOscillator();
  hum.type = "sine";
  hum.frequency.value = 43;
  hum.connect(humGain);
  hum.start();

  const tone = (kind: "lock" | "step" | "awaken" | "roar") => {
    const now = context.currentTime;
    const gain = context.createGain();
    const oscillator = context.createOscillator();
    const frequencies = { lock: 260, step: 92, awaken: 38, roar: 57 };
    oscillator.frequency.setValueAtTime(frequencies[kind], now);
    oscillator.frequency.exponentialRampToValueAtTime(kind === "lock" ? 510 : 26, now + (kind === "awaken" ? 1.5 : 0.48));
    oscillator.type = kind === "lock" ? "sine" : "sawtooth";
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(kind === "awaken" ? 0.7 : 0.22, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (kind === "awaken" ? 1.8 : 0.62));
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start(now);
    oscillator.stop(now + (kind === "awaken" ? 1.9 : 0.7));
  };

  return { context, tone, close: () => context.close() };
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

function BoneHandIcon() {
  return (
    <svg viewBox="0 0 74 92" aria-hidden="true" className="bone-hand-icon">
      <path d="M35 83C20 76 17 66 18 54l-1-18c0-5 7-6 8-1l2 15-1-31c0-6 8-6 9-1l2 28 1-35c0-6 9-6 9 0l-1 36 5-30c1-6 9-4 8 2l-3 31 5-19c2-5 9-3 7 3l-6 27c-2 11-9 19-18 22Z" />
      {["27,18", "37,47", "42,11", "52,18", "62,33", "19,36", "44,78"].map((point) => {
        const [cx, cy] = point.split(",");
        return <circle key={point} cx={cx} cy={cy} r="1.8" />;
      })}
    </svg>
  );
}

export default function RitualExperience() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const skeletonRef = useRef<HTMLCanvasElement>(null);
  const detectorRef = useRef<HandLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef(0);
  const introTimerRef = useRef<number | null>(null);
  const trailRef = useRef<TrailPoint[]>([]);
  const stepRef = useRef(0);
  const holdRef = useRef({ gesture: "sleep" as RitualGesture, since: 0 });
  const lastDetectionRef = useRef(0);
  const fingerSequenceRef = useRef({ last: 0, peak: 0, since: 0 });
  const soundRef = useRef<ReturnType<typeof createAudioEngine>>(null);
  const previousGestureRef = useRef<RitualGesture>("sleep");
  const signalRef = useRef<RitualSignal>({ ...INITIAL_SIGNAL });

  const [mode, setMode] = useState<TrackingMode>("requesting");
  const [intro, setIntro] = useState(true);
  const [monitorOpen, setMonitorOpen] = useState(true);
  const [handFound, setHandFound] = useState(false);
  const [gesture, setGesture] = useState<RitualGesture>("sleep");
  const [step, setStep] = useState(0);
  const [energy, setEnergy] = useState(7);
  const [awakened, setAwakened] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [fps, setFps] = useState(0);
  const [mechanism, setMechanism] = useState(false);
  const [cameraError, setCameraError] = useState("");

  const playSound = useCallback((kind: "lock" | "step" | "awaken" | "roar") => {
    if (!soundOn) return;
    soundRef.current?.tone(kind);
  }, [soundOn]);

  const setRitualStep = useCallback((nextStep: number, detectedGesture: RitualGesture) => {
    if (nextStep <= stepRef.current || signalRef.current.awakened) return;
    stepRef.current = nextStep;
    setStep(nextStep);
    const nextEnergy = Math.min(100, 7 + nextStep * 23.25);
    signalRef.current.energy = nextEnergy;
    setEnergy(Math.round(nextEnergy));
    playSound(nextStep === 4 ? "awaken" : detectedGesture === "pinch" ? "lock" : "step");
    if (nextStep === 4) {
      signalRef.current.awakened = true;
      setAwakened(true);
    }
  }, [playSound]);

  const updateStateMachine = useCallback((detected: RitualGesture, points: NormalizedLandmark[], extendedCount: number) => {
    const now = performance.now();
    if (holdRef.current.gesture !== detected) holdRef.current = { gesture: detected, since: now };
    const heldFor = now - holdRef.current.since;

    if (stepRef.current === 0 && detected === "open" && heldFor > 430) setRitualStep(1, detected);
    if (stepRef.current === 1 && detected === "pinch" && heldFor > 260) setRitualStep(2, detected);

    if (detected === "point" && stepRef.current === 2) {
      trailRef.current.push({ x: 1 - points[8].x, y: points[8].y, time: now });
      trailRef.current = trailRef.current.filter((point) => now - point.time < 2600);
      if (hasDrawnCircle(trailRef.current)) {
        signalRef.current.gesture = "circle";
        setGesture("circle");
        setRitualStep(3, "circle");
        trailRef.current = [];
      }
    } else if (detected !== "point") {
      trailRef.current = trailRef.current.filter((point) => now - point.time < 700);
    }

    if (stepRef.current === 3 && detected === "fist" && heldFor > 420) setRitualStep(4, detected);

    const sequence = fingerSequenceRef.current;
    if (extendedCount > sequence.last && extendedCount <= sequence.last + 2) {
      if (!sequence.since || now - sequence.since > 2400) {
        sequence.since = now;
        sequence.peak = extendedCount;
      } else {
        sequence.peak = Math.max(sequence.peak, extendedCount);
      }
    }
    if (sequence.peak >= 5 && now - sequence.since < 2400) {
      signalRef.current.mechanismPulse = 1;
      setMechanism(true);
      window.setTimeout(() => setMechanism(false), 1400);
      sequence.peak = 0;
      sequence.since = 0;
    }
    sequence.last = extendedCount;
  }, [setRitualStep]);

  const drawSkeleton = useCallback((points: NormalizedLandmark[] | null, visible: number) => {
    const canvas = skeletonRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dpr = Math.min(window.devicePixelRatio, 2);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Black background — always pure black so the monitor is a black screen
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, rect.width, rect.height);

    // Subtle scanline / ritual grid backdrop
    ctx.strokeStyle = "rgba(201,169,97,0.08)";
    ctx.lineWidth = 1;
    for (let y = 0; y < rect.height; y += 6) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(rect.width, y);
      ctx.stroke();
    }
    // Crosshair
    ctx.strokeStyle = "rgba(201,169,97,0.18)";
    ctx.beginPath();
    ctx.moveTo(rect.width / 2, 0);
    ctx.lineTo(rect.width / 2, rect.height);
    ctx.moveTo(0, rect.height / 2);
    ctx.lineTo(rect.width, rect.height / 2);
    ctx.stroke();

    if (!points || visible <= 0.01) {
      // No hand — show placeholder text
      ctx.fillStyle = "rgba(201,169,97,0.35)";
      ctx.font = `${Math.max(8, rect.width * 0.07)}px ${"Times New Roman, serif"}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("等待手印", rect.width / 2, rect.height / 2);
      return;
    }

    // The MediaPipe coordinates are already normalized 0..1 from the camera feed.
    // The camera feed aspect ratio differs from the monitor's, so letterbox the
    // skeleton the same way the original mirror video did.
    const video = videoRef.current;
    const videoAspect = video?.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
    const viewportAspect = rect.width / rect.height;
    let drawWidth = rect.width;
    let drawHeight = rect.height;
    let offsetX = 0;
    let offsetY = 0;
    if (videoAspect > viewportAspect) {
      drawWidth = rect.height * videoAspect;
      offsetX = (rect.width - drawWidth) / 2;
    } else {
      drawHeight = rect.width / videoAspect;
      offsetY = (rect.height - drawHeight) / 2;
    }
    const mapped = points.map((point) => ({
      x: offsetX + (1 - point.x) * drawWidth,
      y: offsetY + point.y * drawHeight,
      z: point.z,
    }));

    ctx.globalAlpha = Math.min(1, visible + 0.25);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Bone connections — gold with red glow
    ctx.strokeStyle = "rgba(201,169,97,0.95)";
    ctx.lineWidth = 1.8;
    ctx.shadowColor = "rgba(189,23,23,0.9)";
    ctx.shadowBlur = 6;
    CONNECTIONS.forEach(([from, to]) => {
      ctx.beginPath();
      ctx.moveTo(mapped[from].x, mapped[from].y);
      ctx.lineTo(mapped[to].x, mapped[to].y);
      ctx.stroke();
    });

    // Joints — bright bone-white
    ctx.shadowColor = "rgba(255,255,255,0.85)";
    ctx.shadowBlur = 5;
    ctx.fillStyle = "#f3efe3";
    mapped.forEach((point, index) => {
      const radius = Math.max(1.6, 2.4 - point.z * 2.2) + (index === 0 ? 1.0 : 0);
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fill();
    });

    // Fingertips — red pulse on tips
    ctx.shadowColor = "rgba(189,23,23,1)";
    ctx.shadowBlur = 8;
    ctx.fillStyle = "#bd1717";
    [4, 8, 12, 16, 20].forEach((tip) => {
      const p = mapped[tip];
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }, []);

  const processLandmarks = useCallback((points: NormalizedLandmark[]) => {
    const classified = classifyGesture(points);
    const mirroredX = 1 - points[9].x;
    const now = performance.now();
    const detected = classified.gesture;
    const signal = signalRef.current;
    signal.gesture = detected;
    signal.handVisible = Math.min(1, signal.handVisible + 0.15);
    signal.handX += (mirroredX - signal.handX) * 0.32;
    signal.handY += (points[9].y - signal.handY) * 0.32;
    signal.openness = classified.extendedCount / 5;
    signal.rotation = detected === "point" ? (mirroredX - 0.5) * 1.9 : detected === "open" ? 0.34 : 0.08;
    signal.lockPulse = detected === "pinch" ? Math.min(1, signal.lockPulse + 0.16) : signal.lockPulse * 0.86;
    signal.lockLayer = Math.min(2, Math.floor(points[8].y * 3));
    signal.mechanismPulse *= 0.94;
    signal.roarPulse *= 0.92;

    if (signal.awakened) {
      if (detected === "open") signal.roarPulse = Math.min(1, signal.roarPulse + 0.07);
      if (detected === "fist") signal.rotation = -0.45;
    }

    if (detected !== previousGestureRef.current) {
      previousGestureRef.current = detected;
      setGesture(detected);
      if (detected === "pinch") playSound("lock");
    }
    updateStateMachine(detected, points, classified.extendedCount);
    lastDetectionRef.current = now;
  }, [playSound, updateStateMachine]);

  useEffect(() => {
    let cancelled = false;

    const start = async () => {
      setMode("requesting");
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("此浏览器不支持摄像头访问");
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 60 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setMode("loading");

        const { FilesetResolver, HandLandmarker } = await import("@mediapipe/tasks-vision");
        const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
        const detector = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: "/mediapipe/hand_landmarker.task", delegate: "GPU" },
          runningMode: "VIDEO",
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.48,
          minTrackingConfidence: 0.48,
        });
        if (cancelled) {
          detector.close();
          return;
        }
        detectorRef.current = detector;
        setMode("live");
      } catch (error) {
        const message = error instanceof Error ? error.message : "摄像头权限未授予";
        setCameraError(message.includes("Permission") || message.includes("denied") ? "镜头封印 · 已进入静默演示" : message);
        setMode("silent");
      }
    };

    void start();
    return () => {
      cancelled = true;
      detectorRef.current?.close();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    let lastVideoTime = -1;
    let lastFpsUpdate = performance.now();
    let frames = 0;
    let previousPoints: NormalizedLandmark[] | null = null;

    const loop = () => {
      frameRef.current = requestAnimationFrame(loop);
      const video = videoRef.current;
      const detector = detectorRef.current;
      const now = performance.now();
      let found = false;

      if (mode === "live" && video && detector && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        try {
          const result = detector.detectForVideo(video, now);
          const points = result.landmarks[0] ?? null;
          if (points) {
            found = true;
            previousPoints = points;
            processLandmarks(points);
          }
        } catch {
          // A dropped inference frame should not interrupt the ritual loop.
        }
        frames += 1;
        if (now - lastFpsUpdate > 1000) {
          setFps(Math.round((frames * 1000) / (now - lastFpsUpdate)));
          frames = 0;
          lastFpsUpdate = now;
        }
      }

      if (found) {
        if (!handFound) setHandFound(true);
      } else if (now - lastDetectionRef.current > 170) {
        const signal = signalRef.current;
        signal.handVisible *= 0.91;
        signal.lockPulse *= 0.9;
        if (signal.handVisible < 0.08 && handFound) {
          setHandFound(false);
          if (!signal.awakened) {
            signal.gesture = "sleep";
            setGesture("sleep");
          }
        }
      }
      drawSkeleton(previousPoints, signalRef.current.handVisible);
    };

    loop();
    return () => cancelAnimationFrame(frameRef.current);
  }, [drawSkeleton, handFound, mode, processLandmarks]);

  useEffect(() => {
    if (mode !== "silent") return;
    const started = performance.now();
    let frame = 0;
    const demo = () => {
      frame = requestAnimationFrame(demo);
      const elapsed = (performance.now() - started) / 1000;
      const phase = elapsed % 18;
      const signal = signalRef.current;
      signal.handVisible = 0;
      signal.handX = 0.5 + Math.sin(elapsed * 0.43) * 0.2;
      signal.handY = 0.5 + Math.cos(elapsed * 0.34) * 0.1;
      signal.rotation = Math.sin(elapsed * 0.4) * 0.3;
      signal.lockPulse *= 0.93;
      let demoGesture: RitualGesture = "sleep";
      if (phase > 2 && phase < 5) demoGesture = "open";
      if (phase >= 5 && phase < 7) demoGesture = "pinch";
      if (phase >= 7 && phase < 12) demoGesture = "point";
      if (phase >= 12 && phase < 14) demoGesture = "fist";
      signal.gesture = demoGesture;
      signal.openness = demoGesture === "open" ? 1 : demoGesture === "fist" ? 0 : 0.45;
      if (demoGesture === "pinch") signal.lockPulse = 0.9;
      if (!signal.awakened) {
        const previewEnergy = Math.min(76, 13 + elapsed * 1.1);
        signal.energy = previewEnergy;
        setEnergy((current) => Math.abs(current - previewEnergy) > 3 ? Math.round(previewEnergy) : current);
      }
    };
    demo();
    return () => cancelAnimationFrame(frame);
  }, [mode]);

  useEffect(() => {
    introTimerRef.current = window.setTimeout(() => setIntro(false), 4300);
    return () => {
      if (introTimerRef.current) window.clearTimeout(introTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!awakened) return;
    const roar = window.setInterval(() => {
      if (signalRef.current.gesture === "open") {
        signalRef.current.roarPulse = 1;
        playSound("roar");
      }
    }, 2600);
    return () => window.clearInterval(roar);
  }, [awakened, playSound]);

  const enableSound = async () => {
    if (!soundRef.current) soundRef.current = createAudioEngine();
    if (!soundRef.current) return;
    await soundRef.current.context.resume();
    setSoundOn(true);
  };

  const skipIntro = () => {
    setIntro(false);
    void enableSound();
  };

  return (
    <main className={`ritual-app ${awakened ? "is-awakened" : ""}`}>
      <RitualCanvas signalRef={signalRef} />
      <div className="ink-vignette" aria-hidden="true" />
      <div className="paper-tear tear-left" aria-hidden="true" />
      <div className="paper-tear tear-right" aria-hidden="true" />

      <video ref={videoRef} muted playsInline className="camera-source" aria-hidden="true" />

      <header className="site-header">
        <div className="brand-lockup">
          <div className="brand-mark"><span>重</span><span>叙</span><span>日</span></div>
          <div className="brand-copy">
            <strong>REMAINS</strong>
            <small>THE DAY OF RETELLING</small>
          </div>
        </div>
        <div className="ritual-status">
          <i className={mode === "live" ? "live" : ""} />
          <span>{mode === "requesting" ? "请示镜头权限" : mode === "loading" ? "骨相推演中" : mode === "silent" ? "静默演示" : handFound ? "骨相已接引" : "等待手印"}</span>
          <b>NO. 0{Math.min(step + 1, 4)}</b>
        </div>
      </header>

      <aside className={`camera-monitor ${monitorOpen ? "" : "collapsed"}`}>
        <button className="monitor-toggle" onClick={() => setMonitorOpen((open) => !open)} aria-label={monitorOpen ? "收起监控画面" : "展开监控画面"}>
          {monitorOpen ? "×" : "◈"}
        </button>
        <div className="monitor-frame">
          <video ref={(node) => {
            if (node && streamRef.current && node.srcObject !== streamRef.current) {
              node.srcObject = streamRef.current;
              void node.play();
            }
          }} muted playsInline className="monitor-video" />
          <canvas ref={skeletonRef} className="skeleton-canvas" aria-label="手部骨骼追踪画面" />
          <div className="monitor-scan" />
          <div className="monitor-corners" />
        </div>
        <div className="monitor-meta">
          <span>{mode === "live" ? "SKELETON · LOCAL" : "RITUAL · AUTO"}</span>
          <span>{mode === "live" ? `${fps || "--"} FPS` : "NO SIGNAL"}</span>
        </div>
      </aside>

      <aside className="sequence-panel" aria-label="觉醒仪式步骤">
        <div className="sequence-heading">
          <span>AWAKENING RITE</span>
          <b>{String(Math.min(step + 1, 4)).padStart(2, "0")} / 04</b>
        </div>
        <ol>
          {STEPS.map((item, index) => (
            <li key={item.sigil} className={index < step ? "complete" : index === step && !awakened ? "active" : ""}>
              <span className="step-sigil">{index < step ? "印" : item.sigil}</span>
              <div><strong>{item.title}</strong><small>{item.hint}</small></div>
            </li>
          ))}
        </ol>
      </aside>

      <section className="energy-readout" aria-label={`阵法能量 ${energy}%`}>
        <div className="energy-label"><span>阵炁</span><small>RITUAL ENERGY</small></div>
        <div className="energy-track"><i style={{ height: `${energy}%` }} /></div>
        <b>{String(Math.round(energy)).padStart(2, "0")}</b>
      </section>

      <section className="gesture-guide" aria-live="polite">
        <BoneHandIcon />
        <div className="gesture-copy">
          <small>{handFound ? "GESTURE RECOGNIZED" : mode === "silent" ? "SILENT MODE" : "PLACE YOUR HAND"}</small>
          <strong>{gestureName(gesture)}</strong>
          <span>{awakened ? "展掌：咆哮 · 握拳：回首" : STEPS[Math.min(step, 3)].hint}</span>
        </div>
        <div className="gesture-pulse"><i /><i /><i /></div>
      </section>

      <div className="bottom-mantra">
        <span>骨作舟</span><i />
        <span>手为契</span><i />
        <span>旧名焚尽</span>
      </div>

      <button className={`sound-toggle ${soundOn ? "on" : ""}`} onClick={() => soundOn ? setSoundOn(false) : void enableSound()}>
        <span>{soundOn ? "◖))" : "◖"}</span>{soundOn ? "声场已启" : "开启声场"}
      </button>

      {cameraError && mode === "silent" && <div className="silent-notice">{cameraError}</div>}
      {mechanism && <div className="mechanism-flash"><span>五指次第 · 机关已动</span></div>}

      {awakened && (
        <section className="awakening-overlay" aria-label="神兽觉醒">
          <div className="red-flash" />
          <div className="rift"><i /><i /><i /></div>
          <div className="beast-aura" />
          <div className="awakening-title">
            <small>THE ANCIENT ONE HAS ANSWERED</small>
            <h2>神兽 · 已响应</h2>
            <p>共鸣建立　以手势驱使其意志</p>
          </div>
        </section>
      )}

      {intro && (
        <section className="intro-veil" onClick={skipIntro}>
          <div className="intro-sigil"><i /><i /><i /></div>
          <div className="intro-copy">
            <p><span>以骨为引</span><em>·</em><span>以手为媒</span></p>
            <h1>重叙之日</h1>
            <h2>神兽觉醒</h2>
            <small>REMAINS — AN AWAKENING RITUAL</small>
          </div>
          <button onClick={skipIntro}>轻触启坛 · 自动接引镜头</button>
        </section>
      )}
    </main>
  );
}
