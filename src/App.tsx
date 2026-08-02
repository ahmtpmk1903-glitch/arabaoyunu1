import { useEffect, useMemo, useRef, useState } from "react";

type Obstacle = {
  id: number;
  lane: number;
  y: number;
  height: number;
  width: number;
  color: string;
};

type Coin = {
  id: number;
  lane: number;
  y: number;
  size: number;
};

type GameState = {
  playerLane: number;
  obstacles: Obstacle[];
  coins: Coin[];
  score: number;
  bonusScore: number;
  speed: number;
  distance: number;
  spawnTimer: number;
  coinSpawnTimer: number;
  collectedCoins: number;
  nitro: number;
  nitroActive: boolean;
  isRunning: boolean;
  isGameOver: boolean;
};

const LANE_COUNT = 3;
const ROAD_WIDTH = 360;
const ROAD_HEIGHT = 640;
const LANE_WIDTH = ROAD_WIDTH / LANE_COUNT;
const PLAYER_WIDTH = 66;
const PLAYER_HEIGHT = 112;
const PLAYER_Y = ROAD_HEIGHT - PLAYER_HEIGHT - 24;
const BASE_SPEED = 260;
const MAX_SPEED = 700;
const NITRO_MAX = 100;
const HIGH_SCORE_KEY = "asphalt-rush-high-score";

const initialState: GameState = {
  playerLane: 1,
  obstacles: [],
  coins: [],
  score: 0,
  bonusScore: 0,
  speed: BASE_SPEED,
  distance: 0,
  spawnTimer: 0,
  coinSpawnTimer: 0,
  collectedCoins: 0,
  nitro: 30,
  nitroActive: false,
  isRunning: false,
  isGameOver: false,
};

function clampLane(nextLane: number) {
  return Math.max(0, Math.min(LANE_COUNT - 1, nextLane));
}

function randomColor() {
  const colors = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#3b82f6", "#8b5cf6"];
  return colors[Math.floor(Math.random() * colors.length)];
}

function laneToLeft(lane: number, objWidth: number) {
  return lane * LANE_WIDTH + (LANE_WIDTH - objWidth) / 2;
}

function inPlayerZone(y: number, height: number) {
  const bottom = y + height;
  const playerBottom = PLAYER_Y + PLAYER_HEIGHT;
  return bottom >= PLAYER_Y + 10 && y <= playerBottom - 8;
}

function hasCollision(playerLane: number, obstacle: Obstacle) {
  return playerLane === obstacle.lane && inPlayerZone(obstacle.y, obstacle.height);
}

function hasCoinPickup(playerLane: number, coin: Coin) {
  return playerLane === coin.lane && inPlayerZone(coin.y, coin.size);
}

export default function App() {
  const [game, setGame] = useState<GameState>(initialState);
  const [soundOn, setSoundOn] = useState(true);
  const [highScore, setHighScore] = useState(() => {
    if (typeof window === "undefined") {
      return 0;
    }

    const stored = Number(window.localStorage.getItem(HIGH_SCORE_KEY) || 0);
    return Number.isFinite(stored) ? stored : 0;
  });

  const frameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const nextObstacleIdRef = useRef<number>(1);
  const nextCoinIdRef = useRef<number>(1);
  const highScoreRef = useRef<number>(highScore);
  const audioContextRef = useRef<AudioContext | null>(null);

  const laneMarkers = useMemo(() => Array.from({ length: LANE_COUNT - 1 }, (_, i) => i + 1), []);

  useEffect(() => {
    highScoreRef.current = highScore;
  }, [highScore]);

  // Tiny synth effects with Web Audio keep the game lightweight and dependency-free.
  const playTone = (
    fromHz: number,
    toHz: number,
    duration = 0.12,
    type: OscillatorType = "square",
    volume = 0.05,
  ) => {
    if (!soundOn || typeof window === "undefined") {
      return;
    }

    const Context = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) {
      return;
    }

    if (!audioContextRef.current) {
      audioContextRef.current = new Context();
    }

    const ctx = audioContextRef.current;
    if (ctx.state === "suspended") {
      ctx.resume();
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(fromHz, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(60, toHz), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  };

  const persistHighScore = (score: number) => {
    if (score <= highScoreRef.current) {
      return;
    }

    highScoreRef.current = score;
    setHighScore(score);
    window.localStorage.setItem(HIGH_SCORE_KEY, String(score));
  };

  const activateNitro = () => {
    setGame((prev) => {
      if (!prev.isRunning || prev.isGameOver || prev.nitroActive || prev.nitro < 20) {
        return prev;
      }

      playTone(300, 980, 0.18, "sawtooth", 0.045);
      return {
        ...prev,
        nitroActive: true,
      };
    });
  };

  const shiftLane = (direction: -1 | 1) => {
    setGame((prev) => {
      if (!prev.isRunning || prev.isGameOver) {
        return prev;
      }

      const nextLane = clampLane(prev.playerLane + direction);
      if (nextLane !== prev.playerLane) {
        playTone(520, 350, 0.08, "triangle", 0.03);
      }

      return {
        ...prev,
        playerLane: nextLane,
      };
    });
  };

  const resetGame = () => {
    setGame({
      ...initialState,
      isRunning: true,
    });
    playTone(420, 860, 0.16, "triangle", 0.04);
    nextObstacleIdRef.current = 1;
    nextCoinIdRef.current = 1;
    lastTimeRef.current = 0;
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();

      if (event.key === "ArrowLeft" || key === "a") {
        event.preventDefault();
        shiftLane(-1);
      }

      if (event.key === "ArrowRight" || key === "d") {
        event.preventDefault();
        shiftLane(1);
      }

      if (event.key === " " && (!game.isRunning || game.isGameOver)) {
        event.preventDefault();
        resetGame();
      }

      if (event.key === "Shift" || key === "n") {
        event.preventDefault();
        activateNitro();
      }

      if (key === "m") {
        event.preventDefault();
        setSoundOn((prev) => !prev);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [game.isGameOver, game.isRunning]);

  useEffect(() => {
    const tick = (now: number) => {
      frameRef.current = requestAnimationFrame(tick);

      if (!lastTimeRef.current) {
        lastTimeRef.current = now;
        return;
      }

      const deltaSeconds = Math.min((now - lastTimeRef.current) / 1000, 0.04);
      lastTimeRef.current = now;

      setGame((prev) => {
        if (!prev.isRunning || prev.isGameOver) {
          return prev;
        }

        const nextNitro = prev.nitroActive
          ? Math.max(0, prev.nitro - 55 * deltaSeconds)
          : Math.min(NITRO_MAX, prev.nitro + 18 * deltaSeconds);
        const nitroActive = prev.nitroActive && nextNitro > 0;

        const baseSpeed = Math.min(BASE_SPEED + prev.distance * 0.05, MAX_SPEED);
        const speed = baseSpeed + (nitroActive ? 260 : 0);
        const distance = prev.distance + speed * deltaSeconds;

        const movedObstacles = prev.obstacles
          .map((obstacle) => ({
            ...obstacle,
            y: obstacle.y + speed * deltaSeconds,
          }))
          .filter((obstacle) => obstacle.y < ROAD_HEIGHT + obstacle.height);

        const movedCoins = prev.coins
          .map((coin) => ({
            ...coin,
            y: coin.y + speed * deltaSeconds,
          }))
          .filter((coin) => coin.y < ROAD_HEIGHT + coin.size);

        let spawnTimer = prev.spawnTimer + deltaSeconds;
        let coinSpawnTimer = prev.coinSpawnTimer + deltaSeconds;
        const spawnEvery = Math.max(0.36, 1.08 - speed / 930);
        const coinSpawnEvery = Math.max(0.6, 1.4 - speed / 1200);

        if (spawnTimer >= spawnEvery) {
          spawnTimer = 0;
          movedObstacles.push({
            id: nextObstacleIdRef.current++,
            lane: Math.floor(Math.random() * LANE_COUNT),
            y: -180,
            width: 62,
            height: 112,
            color: randomColor(),
          });
        }

        if (coinSpawnTimer >= coinSpawnEvery) {
          coinSpawnTimer = 0;
          movedCoins.push({
            id: nextCoinIdRef.current++,
            lane: Math.floor(Math.random() * LANE_COUNT),
            y: -70,
            size: 34,
          });
        }

        const collectedThisFrame = movedCoins.filter((coin) => hasCoinPickup(prev.playerLane, coin)).length;
        if (collectedThisFrame > 0) {
          playTone(780, 1300, 0.08, "triangle", 0.045);
        }

        const keptCoins = movedCoins.filter((coin) => !hasCoinPickup(prev.playerLane, coin));
        const bonusScore = prev.bonusScore + collectedThisFrame * 45;
        const score = Math.floor(distance / 8) + bonusScore;
        const collectedCoins = prev.collectedCoins + collectedThisFrame;
        const chargedNitro = Math.min(NITRO_MAX, nextNitro + collectedThisFrame * 22);

        const crashed = movedObstacles.some((obstacle) => hasCollision(prev.playerLane, obstacle));
        if (crashed) {
          playTone(190, 70, 0.38, "sawtooth", 0.07);
          persistHighScore(score);
          return {
            ...prev,
            obstacles: movedObstacles,
            coins: keptCoins,
            score,
            bonusScore,
            distance,
            speed,
            spawnTimer,
            coinSpawnTimer,
            collectedCoins,
            nitro: chargedNitro,
            nitroActive: false,
            isRunning: false,
            isGameOver: true,
          };
        }

        return {
          ...prev,
          obstacles: movedObstacles,
          coins: keptCoins,
          score,
          bonusScore,
          distance,
          speed,
          spawnTimer,
          coinSpawnTimer,
          collectedCoins,
          nitro: chargedNitro,
          nitroActive,
        };
      });
    };

    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current);
      }
    };
  }, []);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-neutral-950 px-4 py-8 text-white">
      <div className="mb-5 flex w-full max-w-[900px] items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-cyan-300">Asphalt Rush</p>
          <h1 className="text-3xl font-bold sm:text-4xl">Tarayici Araba Oyunu</h1>
        </div>
        <div className="text-right">
          <p className="text-sm text-neutral-400">Skor / Rekor</p>
          <p className="text-2xl font-bold text-cyan-300">
            {game.score} / <span className="text-amber-300">{highScore}</span>
          </p>
        </div>
      </div>

      <div className="mb-4 flex w-full max-w-[360px] items-center gap-3 text-sm">
        <div className="w-16 text-neutral-300">Nitro</div>
        <div className="h-3 flex-1 overflow-hidden rounded-full bg-neutral-800">
          <div
            className={`h-full transition-all ${game.nitroActive ? "bg-fuchsia-400" : "bg-cyan-400"}`}
            style={{ width: `${game.nitro}%` }}
          />
        </div>
        <div className="w-14 text-right font-semibold text-cyan-300">{Math.round(game.nitro)}%</div>
      </div>

      <div className="relative overflow-hidden border border-neutral-700 bg-neutral-900" style={{ width: ROAD_WIDTH, height: ROAD_HEIGHT }}>
        <div className="absolute inset-0 bg-gradient-to-b from-neutral-800 via-neutral-900 to-black" />

        {laneMarkers.map((marker) => (
          <div
            key={marker}
            className="absolute top-0 h-full w-[4px] bg-repeat-y"
            style={{
              left: marker * LANE_WIDTH - 2,
              backgroundImage:
                "linear-gradient(to bottom, rgba(250,250,250,0.72) 0 44px, transparent 44px 90px)",
              backgroundSize: "4px 90px",
              backgroundPositionY: `${game.distance}px`,
            }}
          />
        ))}

        {game.coins.map((coin) => (
          <div
            key={coin.id}
            className="absolute rounded-full border-2 border-amber-100 bg-amber-400 shadow-[0_0_14px_rgba(250,204,21,0.7)] animate-[spin_1.8s_linear_infinite]"
            style={{
              width: coin.size,
              height: coin.size,
              transform: `translate(${laneToLeft(coin.lane, coin.size)}px, ${coin.y}px)`,
            }}
          >
            <div className="mx-auto mt-[9px] h-3 w-3 rounded-full bg-amber-200/80" />
          </div>
        ))}

        {game.obstacles.map((obstacle) => (
          <div
            key={obstacle.id}
            className="absolute rounded-md border-2 border-black/40"
            style={{
              width: obstacle.width,
              height: obstacle.height,
              transform: `translate(${laneToLeft(obstacle.lane, obstacle.width)}px, ${obstacle.y}px)`,
              backgroundColor: obstacle.color,
            }}
          >
            <div className="mx-auto mt-3 h-4 w-7 rounded bg-white/70" />
            <div className="mx-auto mt-2 h-5 w-12 rounded bg-black/20" />
          </div>
        ))}

        <div
          className={`absolute rounded-md border-2 bg-cyan-500 transition-transform duration-100 ${
            game.nitroActive
              ? "border-fuchsia-300 shadow-[0_0_36px_rgba(232,121,249,0.65)]"
              : "border-cyan-300 shadow-[0_0_26px_rgba(34,211,238,0.48)]"
          }`}
          style={{
            width: PLAYER_WIDTH,
            height: PLAYER_HEIGHT,
            transform: `translate(${laneToLeft(game.playerLane, PLAYER_WIDTH)}px, ${PLAYER_Y}px)`,
          }}
        >
          <div className="mx-auto mt-3 h-4 w-7 rounded bg-white/80" />
          <div className="mx-auto mt-2 h-6 w-12 rounded bg-black/25" />
          {game.nitroActive && (
            <div className="absolute -bottom-4 left-1/2 h-6 w-8 -translate-x-1/2 rounded-full bg-fuchsia-300/80 blur-sm animate-pulse" />
          )}
        </div>

        {!game.isRunning && !game.isGameOver && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 text-center transition-opacity">
            <p className="text-2xl font-semibold">Hazir misin?</p>
            <p className="mt-2 text-sm text-neutral-300">Baslamak icin butona tikla veya Bosluk tusuna bas.</p>
            <button
              onClick={resetGame}
              className="mt-6 cursor-pointer rounded-md bg-cyan-400 px-6 py-3 font-semibold text-black transition hover:bg-cyan-300"
            >
              Oyunu Baslat
            </button>
          </div>
        )}

        {game.isGameOver && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 text-center transition-opacity">
            <p className="text-3xl font-bold text-rose-400">Kaza yaptin</p>
            <p className="mt-2 text-sm text-neutral-200">Skorun: {game.score}</p>
            <p className="mt-1 text-sm text-neutral-300">Toplanan coin: {game.collectedCoins}</p>
            <button
              onClick={resetGame}
              className="mt-6 cursor-pointer rounded-md bg-cyan-400 px-6 py-3 font-semibold text-black transition hover:bg-cyan-300"
            >
              Tekrar Oyna
            </button>
          </div>
        )}
      </div>

      <div className="mt-5 flex w-full max-w-[360px] items-center justify-between gap-2">
        <button
          onClick={() => shiftLane(-1)}
          className="flex-1 cursor-pointer rounded-md border border-neutral-600 bg-neutral-800 py-3 text-lg font-semibold transition hover:bg-neutral-700"
        >
          Sol
        </button>
        <button
          onClick={activateNitro}
          className="flex-1 cursor-pointer rounded-md border border-fuchsia-500/70 bg-fuchsia-900/30 py-3 text-lg font-semibold text-fuchsia-200 transition hover:bg-fuchsia-800/50"
        >
          Nitro
        </button>
        <button
          onClick={() => shiftLane(1)}
          className="flex-1 cursor-pointer rounded-md border border-neutral-600 bg-neutral-800 py-3 text-lg font-semibold transition hover:bg-neutral-700"
        >
          Sag
        </button>
      </div>

      <div className="mt-3 flex w-full max-w-[360px] items-center justify-between text-sm text-neutral-400">
        <p>Coin: {game.collectedCoins}</p>
        <button
          onClick={() => setSoundOn((prev) => !prev)}
          className="cursor-pointer rounded border border-neutral-700 px-3 py-1 text-neutral-200 transition hover:bg-neutral-800"
        >
          Ses: {soundOn ? "Acik" : "Kapali"}
        </button>
      </div>

      <p className="mt-4 text-sm text-neutral-400">Klavye: Sol/Sag Ok ya da A/D, Nitro: Shift veya N, Ses: M</p>
    </main>
  );
}
