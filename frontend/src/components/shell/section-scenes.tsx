import type * as React from "react";

/** Start delay of one shape's motion. */
const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

const star = (x: number, y: number, r: number) =>
  `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`;

const person = (x: number, delay: number, y = 0) => (
  <g className="sl-pop" style={d(delay)}>
    <circle cx={x} cy={46 + y} r="11" className="soft" />
    <path d={`M${x - 17} ${86 + y}c0-24 34-24 34 0`} className="soft" />
  </g>
);

const gear = (x: number, y: number, r: number, className: string) => (
  <g className={className}>
    <circle cx={x} cy={y} r={r} />
    <circle cx={x} cy={y} r={r / 3} className="light" />
    {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => {
      const radians = (angle * Math.PI) / 180;
      return (
        <line
          key={angle}
          x1={x + Math.cos(radians) * r}
          y1={y + Math.sin(radians) * r}
          x2={x + Math.cos(radians) * (r + 8)}
          y2={y + Math.sin(radians) * (r + 8)}
        />
      );
    })}
  </g>
);

const reportPage = (
  <>
    <path d="M32 14h40l18 18v74H32z" className="soft sl-pop" />
    {[48, 62, 76, 90].map((y, i) => (
      <path
        key={y}
        d={`M44 ${y}h${i === 3 ? 20 : 34}`}
        pathLength="100"
        className="light sl-draw"
        style={d(150 + i * 140)}
      />
    ))}
  </>
);

/** One drawing per sidebar section (the second path segment), in a 120×120 box. */
export const scenes: Record<string, React.ReactNode> = {
  // Chart bars shoot up.
  dashboard: (
    <>
      <path d="M12 104h96" />
      {[34, 58, 44, 78].map((h, i) => (
        <rect
          key={i}
          x={20 + i * 23}
          y={100 - h}
          width="14"
          height={h}
          rx="4"
          className="soft sl-grow"
          style={d(i * 110)}
        />
      ))}
    </>
  ),
  // Sparkles twinkle around a core.
  "istiak-ai": (
    <>
      <circle cx="60" cy="60" r="44" strokeDasharray="6 14" className="sl-spin" />
      <path d={star(60, 60, 28)} className="solid sl-twinkle" />
      <path d={star(94, 28, 13)} className="solid sl-twinkle" style={d(220)} />
      <path d={star(26, 92, 10)} className="solid sl-twinkle" style={d(420)} />
    </>
  ),
  // Teammates arrive one by one.
  employees: (
    <>
      {person(24, 260, 8)}
      {person(96, 420, 8)}
      {person(60, 60, -6)}
    </>
  ),
  // A scan line reads a fingerprint.
  fingerprint: (
    <>
      {[
        "M30 92C22 62 30 24 60 24s40 34 32 62",
        "M42 98C34 66 40 38 60 38s24 24 20 54",
        "M54 100C46 74 48 52 60 52s12 20 8 44",
        "M60 66v14",
      ].map((path, i) => (
        <path key={path} d={path} pathLength="100" className="sl-draw" style={d(i * 110)} />
      ))}
      <path d="M14 60h92" className="light sl-scan" />
    </>
  ),
  // Office towers are built.
  departments: (
    <>
      <path d="M8 106h104" />
      {[
        [16, 54],
        [46, 86],
        [78, 66],
      ].map(([x, h], i) => (
        <g key={x} className="sl-grow" style={d(i * 160)}>
          <rect x={x} y={106 - h} width="26" height={h} rx="3" className="soft" />
          {Array.from({ length: Math.floor(h / 20) }, (_, row) => (
            <path key={row} d={`M${x + 7} ${116 - h + row * 17}h12`} className="light" />
          ))}
        </g>
      ))}
    </>
  ),
  // An ID badge flips into place.
  roles: (
    <g className="sl-flip">
      <rect x="14" y="28" width="92" height="66" rx="10" className="soft" />
      <path d="M50 28v-10h20v10" />
      <circle cx="40" cy="54" r="9" />
      <path d="M26 80c0-16 28-16 28 0M66 52h26M66 66h26M66 80h16" className="light" />
    </g>
  ),
  // A checklist ticks itself off.
  tasks: (
    <>
      {[30, 60, 90].map((y, i) => (
        <g key={y}>
          <rect x="16" y={y - 11} width="22" height="22" rx="6" className="soft sl-pop" style={d(i * 120)} />
          <path
            d={`M21 ${y}l5 6 10-12`}
            pathLength="100"
            className="light sl-draw"
            style={d(200 + i * 220)}
          />
          <path d={`M52 ${y}h${52 - i * 8}`} pathLength="100" className="sl-draw" style={d(i * 120)} />
        </g>
      ))}
    </>
  ),
  // Calendar days light up in turn.
  attendance: (
    <>
      <rect x="14" y="20" width="92" height="86" rx="10" />
      <path d="M14 42h92M38 12v18M82 12v18" />
      {Array.from({ length: 12 }, (_, i) => (
        <rect
          key={i}
          x={25 + (i % 4) * 19}
          y={52 + Math.floor(i / 4) * 17}
          width="12"
          height="10"
          rx="3"
          className="solid sl-pop"
          style={d(i * 60)}
        />
      ))}
    </>
  ),
  // Holiday: the sun rises over the sea.
  leave: (
    <>
      <g className="sl-rise">
        <circle cx="60" cy="58" r="20" className="soft" />
        <path d="M60 22v-10M90 34l8-8M100 60h12M30 34l-8-8M20 60H8" className="light" />
      </g>
      <path d="M8 84q13-12 26 0t26 0 26 0 26 0" className="sl-slide" />
      <path d="M8 102q13-12 26 0t26 0 26 0 26 0" className="sl-slide-back" />
    </>
  ),
  // Clock hands race past closing time.
  overtime: (
    <>
      <circle cx="60" cy="60" r="46" className="soft" />
      <path d="M60 60V28" className="light sl-spin sl-hand" />
      <path d="M60 60h20" className="sl-spin sl-hand" style={{ animationDuration: "3900ms" }} />
      <circle cx="60" cy="60" r="4" className="solid" />
    </>
  ),
  // Rule sliders find their settings.
  "kpi-rules": (
    <>
      {[28, 60, 92].map((y, i) => (
        <g key={y}>
          <path d={`M16 ${y}h88`} />
          <circle
            cx="60"
            cy={y}
            r="10"
            className={`solid ${i === 1 ? "sl-slide-back" : "sl-slide"}`}
            style={d(i * 130)}
          />
        </g>
      ))}
    </>
  ),
  // A big star bursts with small ones.
  points: (
    <>
      <path d="M60 18l12 27 30 3-22 20 6 30-26-15-26 15 6-30-22-20 30-3z" className="soft sl-pop" />
      {[
        [16, 24],
        [104, 22],
        [12, 88],
        [108, 86],
        [60, 112],
      ].map(([x, y], i) => (
        <path key={i} d={star(x, y, 8)} className="solid sl-pop" style={d(280 + i * 90)} />
      ))}
    </>
  ),
  // The podium rises and the winner's crown drops.
  leaderboards: (
    <>
      <rect x="12" y="74" width="30" height="34" rx="4" className="soft sl-grow" style={d(160)} />
      <rect x="45" y="56" width="30" height="52" rx="4" className="soft sl-grow" />
      <rect x="78" y="84" width="30" height="24" rx="4" className="soft sl-grow" style={d(300)} />
      <path d="M42 40l-4-26 12 11 10-17 10 17 12-11-4 26z" className="light sl-drop" style={d(420)} />
    </>
  ),
  // Coins stack up.
  salary: (
    <>
      {[
        [34, 5],
        [84, 3],
      ].flatMap(([x, count], column) =>
        Array.from({ length: count }, (_, i) => (
          <ellipse
            key={`${x}-${i}`}
            cx={x}
            cy={100 - i * 15}
            rx="22"
            ry="8"
            className="soft sl-drop"
            style={d(column * 150 + i * 90)}
          />
        )),
      )}
      <path d={star(86, 36, 11)} className="solid sl-twinkle" />
    </>
  ),
  // A report writes itself.
  "daily-reports": reportPage,
  "daily-report": reportPage,
  // A trend line is drawn and analysed.
  "ai-reports": (
    <>
      <path d="M16 14v90h92" />
      <path d="M24 88l22-24 18 12 36-46" pathLength="100" className="light sl-draw" />
      {[
        [46, 64],
        [64, 76],
        [100, 30],
      ].map(([x, y], i) => (
        <circle key={x} cx={x} cy={y} r="6" className="solid sl-pop" style={d(250 + i * 180)} />
      ))}
      <path d={star(40, 28, 13)} className="solid sl-twinkle" />
    </>
  ),
  // Two sides of a conversation.
  complaints: (
    <>
      <path d="M12 18h66v40H36l-14 14V58H12z" className="soft sl-pop" />
      <g className="sl-pop" style={d(260)}>
        <path d="M108 52H50v38h34l14 14V90h10z" className="soft" />
        {[66, 79, 92].map((x, i) => (
          <circle key={x} cx={x} cy="71" r="4" className="solid sl-twinkle" style={d(i * 160)} />
        ))}
      </g>
    </>
  ),
  // Gears turn against each other.
  settings: (
    <>
      {gear(46, 50, 24, "sl-spin")}
      {gear(86, 86, 14, "sl-spin-back")}
    </>
  ),
  // Book pages turn.
  manual: (
    <>
      <path
        d="M60 28C46 16 24 18 12 24v74c12-6 34-8 48 4 14-12 36-10 48-4V24c-12-6-34-8-48 4zM60 28v74"
        className="soft"
      />
      {[0, 200, 400].map((delay) => (
        <path
          key={delay}
          d="M60 30c12-9 30-9 40-5v68c-10-4-28-4-40 5z"
          className="light sl-page"
          style={d(delay)}
        />
      ))}
    </>
  ),
  // A meeting screen with voices around it.
  meetings: (
    <>
      <rect x="18" y="14" width="84" height="52" rx="8" className="soft sl-pop" />
      {[38, 52, 66, 80].map((x, i) => (
        <rect
          key={x}
          x={x}
          y="26"
          width="6"
          height="28"
          rx="3"
          className="solid sl-twinkle"
          style={d(i * 130)}
        />
      ))}
      {[28, 60, 92].map((x, i) => (
        <circle key={x} cx={x} cy="92" r="11" className="soft sl-drop" style={d(200 + i * 130)} />
      ))}
    </>
  ),
  // Steam over a warm cup.
  lunch: (
    <>
      {[42, 58, 74].map((x, i) => (
        <path key={x} d={`M${x} 44q-9-9 0-18t0-18`} className="light sl-steam" style={d(i * 180)} />
      ))}
      <path d="M26 56h66v24a30 30 0 0 1-30 30h-6a30 30 0 0 1-30-30z" className="soft" />
      <path d="M92 64h6a13 13 0 0 1 0 26h-8" />
    </>
  ),
  // A secured profile.
  profile: (
    <>
      <circle cx="60" cy="60" r="48" pathLength="100" className="sl-draw" />
      <circle cx="60" cy="48" r="15" className="soft sl-pop" style={d(150)} />
      <path d="M34 92c2-30 50-30 52 0" className="soft sl-pop" style={d(260)} />
      <g className="sl-pop" style={d(480)}>
        <circle cx="94" cy="94" r="17" className="solid" />
        <path d="M86 94l6 6 11-12" style={{ stroke: "var(--color-navy)" }} />
      </g>
    </>
  ),
};
