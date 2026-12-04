/**
 * 背景：暮色天空、纸纹、太阳、云、远山和两盏纸灯笼。全部是这里手画的形状，
 * 不使用任何电影的角色、场景或标志。
 */
export function Scenery() {
  return (
    <div className="scenery" aria-hidden="true">
      <svg className="sc-main" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id="sc-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#8fb5d3" />
            <stop offset="0.36" stopColor="#d4c4da" />
            <stop offset="0.6" stopColor="#f5c9a6" />
            <stop offset="1" stopColor="#f2b789" />
          </linearGradient>
          <radialGradient id="sc-sun-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#ffe8b4" stopOpacity="0.95" />
            <stop offset="0.45" stopColor="#f6c37a" stopOpacity="0.6" />
            <stop offset="1" stopColor="#f6c37a" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="sc-lantern-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#ffd38f" stopOpacity="0.85" />
            <stop offset="1" stopColor="#ffd38f" stopOpacity="0" />
          </radialGradient>
          <filter id="sc-paper">
            <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="3" stitchTiles="stitch" />
            <feColorMatrix values="0 0 0 0 0.42  0 0 0 0 0.3  0 0 0 0 0.22  0 0 0 0.09 0" />
          </filter>
        </defs>

        <rect width="1440" height="900" fill="url(#sc-sky)" />

        <g className="sc-twinkle" fill="#fffaf0">
          <path d="M300 70l3 9 9 3-9 3-3 9-3-9-9-3 9-3z" />
          <path d="M640 40l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" opacity="0.8" />
          <path d="M1010 60l2.5 7 7 2.5-7 2.5-2.5 7-2.5-7-7-2.5 7-2.5z" opacity="0.9" />
          <path d="M1340 50l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" opacity="0.7" />
        </g>

        <circle cx="1160" cy="215" r="220" fill="url(#sc-sun-glow)" />
        <circle cx="1160" cy="215" r="64" fill="#ffe2a6" stroke="#e39f5a" strokeWidth="2.5" />
        <path d="M1128 196q8-8 16-2" fill="none" stroke="#fff6dc" strokeWidth="4" strokeLinecap="round" opacity="0.8" />

        <g className="sc-drift" fill="#fff8ee" stroke="#8a6a58" strokeWidth="2.2" strokeLinejoin="round" strokeOpacity="0.35">
          <path d="M70 172c34-44 92-52 134-20 26-40 94-46 132-6 38-8 74 10 82 38-72 20-258 22-348-12z" />
          <path d="M860 150c34-40 92-44 128-12 30-34 98-30 124 8 28-6 54 12 50 34-88 16-244 14-302-30z" />
          <path d="M1250 96c18-22 50-24 70-6 18-18 54-14 66 6 18-2 32 8 30 20-54 10-140 8-166-20z" />
        </g>

        <g fill="none" stroke="#5f6c86" strokeWidth="2.2" strokeLinecap="round" opacity="0.55">
          <path d="M420 250q8-7 14 0q6-7 14 0" />
          <path d="M466 228q6-5 11 0q5-5 11 0" />
          <path d="M386 222q6-5 10 0q5-5 10 0" />
        </g>

        <path
          d="M0 560C160 500 280 620 470 540C700 440 820 610 1040 520C1220 450 1340 540 1440 500L1440 900L0 900Z"
          fill="#93b79c"
          stroke="#5d7f66"
          strokeWidth="2.5"
          strokeOpacity="0.45"
        />
        <g fill="#7ea488" stroke="#4f6e57" strokeWidth="2" strokeOpacity="0.5">
          <circle cx="560" cy="505" r="16" />
          <circle cx="588" cy="498" r="12" />
          <circle cx="900" cy="560" r="14" />
          <circle cx="1250" cy="500" r="15" />
          <circle cx="1276" cy="508" r="10" />
        </g>
        <path
          d="M0 650C210 580 390 730 620 640C860 545 1040 710 1440 620L1440 900L0 900Z"
          fill="#71997b"
          stroke="#4b6b54"
          strokeWidth="2.5"
          strokeOpacity="0.45"
        />
        <path
          d="M0 760C240 700 500 830 760 750C1040 660 1220 800 1440 730L1440 900L0 900Z"
          fill="#517f61"
          stroke="#3d5f48"
          strokeWidth="2.5"
          strokeOpacity="0.5"
        />
        <g fill="#f7e1b9" stroke="#8a6a58" strokeWidth="1.2" strokeOpacity="0.5">
          <circle cx="330" cy="720" r="4" />
          <circle cx="342" cy="714" r="3" />
          <circle cx="1080" cy="740" r="4" />
          <circle cx="1350" cy="700" r="3.5" />
        </g>

        <rect width="1440" height="900" filter="url(#sc-paper)" />

        <g className="sc-sway sc-lantern-wide">
          <circle cx="118" cy="498" r="74" fill="url(#sc-lantern-glow)" />
          <path d="M118 352C118 396 115 428 118 448" stroke="#5a3a2a" strokeWidth="3" fill="none" strokeLinecap="round" />
          <rect x="92" y="448" width="52" height="70" rx="24" fill="#f0b15e" stroke="#5a3a2a" strokeWidth="3" />
          <path d="M96 470H140M96 494H140" stroke="#c4653a" strokeWidth="2" opacity="0.75" />
          <rect x="104" y="516" width="28" height="8" rx="3" fill="#5a3a2a" />
        </g>
        <g className="sc-sway sc-sway-late sc-lantern-wide">
          <circle cx="1320" cy="540" r="66" fill="url(#sc-lantern-glow)" />
          <path d="M1320 394C1324 436 1316 468 1320 486" stroke="#5a3a2a" strokeWidth="3" fill="none" strokeLinecap="round" />
          <rect x="1296" y="486" width="48" height="64" rx="22" fill="#f4bc6c" stroke="#5a3a2a" strokeWidth="3" />
          <path d="M1300 506H1340M1300 528H1340" stroke="#c4653a" strokeWidth="2" opacity="0.75" />
          <rect x="1306" y="548" width="28" height="7" rx="3" fill="#5a3a2a" />
        </g>

        <g className="sc-twinkle sc-twinkle-late" fill="#fff1c2">
          <circle cx="250" cy="640" r="3.5" />
          <circle cx="1190" cy="660" r="3.5" />
          <circle cx="1214" cy="640" r="2.5" />
          <circle cx="700" cy="700" r="2.5" />
        </g>
      </svg>
      <NarrowLantern side="left" />
      <NarrowLantern side="right" />
    </div>
  );
}

/** 窄屏竖图会把画面两侧裁掉，聊天屏用这两盏同样画法的灯笼挂在纸卡两侧的空隙里。 */
function NarrowLantern({ side }: { side: "left" | "right" }) {
  const warm = side === "left" ? "#f0b15e" : "#f4bc6c";
  const drop = side === "left" ? 170 : 290;
  return (
    <svg className={`sc-narrow sc-narrow-${side}`} viewBox={`0 0 60 ${drop + 72}`}>
      <g className={side === "left" ? "sc-sway" : "sc-sway sc-sway-late"}>
        <circle cx="30" cy={drop + 36} r="30" fill="url(#sc-lantern-glow)" />
        <path d={`M30 0C30 ${drop * 0.4} 27 ${drop * 0.75} 30 ${drop}`} stroke="#5a3a2a" strokeWidth="3" fill="none" strokeLinecap="round" />
        <rect x="7" y={drop} width="46" height="62" rx="21" fill={warm} stroke="#5a3a2a" strokeWidth="3" />
        <path d={`M11 ${drop + 20}H49M11 ${drop + 42}H49`} stroke="#c4653a" strokeWidth="2" opacity="0.75" />
        <rect x="17" y={drop + 60} width="26" height="7" rx="3" fill="#5a3a2a" />
      </g>
    </svg>
  );
}
