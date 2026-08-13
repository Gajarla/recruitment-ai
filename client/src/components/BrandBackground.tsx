// A background motif built around the product's actual purpose — candidates on
// one side, positions on the other, connected by match lines — rather than a
// stock photo or a repeated logo. Reused by the Landing page (fuller) and the
// Login page (subtler) so the two feel like one visual family.

const LEFT_NODES = [70, 190, 320, 460, 590, 720];
const RIGHT_NODES = [110, 240, 380, 500, 630, 750];
const LINKS: [number, number][] = [
  [0, 2],
  [1, 0],
  [2, 4],
  [3, 1],
  [4, 5],
  [5, 3],
  [0, 5],
  [3, 4],
];

const LEFT_X = 140;
const RIGHT_X = 1060;

export function BrandBackground({
  className = "",
  variant = "hero",
}: {
  className?: string;
  variant?: "hero" | "subtle";
}) {
  const isHero = variant === "hero";

  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(1100px circle at 8% -10%, rgba(0,114,237,0.32), transparent 55%), radial-gradient(900px circle at 95% 110%, rgba(231,176,34,0.2), transparent 50%)",
        }}
      />
      <svg
        viewBox="0 0 1200 800"
        preserveAspectRatio="xMidYMid slice"
        className={`absolute inset-0 h-full w-full ${isHero ? "opacity-[0.4]" : "opacity-[0.16]"}`}
      >
        <defs>
          <filter id="brand-bg-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g filter="url(#brand-bg-glow)">
          {LINKS.map(([a, b], i) => (
            <line
              key={i}
              x1={LEFT_X}
              y1={LEFT_NODES[a]}
              x2={RIGHT_X}
              y2={RIGHT_NODES[b]}
              stroke={i % 2 === 0 ? "#3894ff" : "#e7b022"}
              strokeWidth={1.5}
              strokeOpacity={0.6}
            />
          ))}
          {LEFT_NODES.map((y, i) => (
            <circle key={`l${i}`} cx={LEFT_X} cy={y} r={7} fill="#3894ff" />
          ))}
          {RIGHT_NODES.map((y, i) => (
            <circle key={`r${i}`} cx={RIGHT_X} cy={y} r={9} fill="none" stroke="#e7b022" strokeWidth={2.5} />
          ))}
        </g>
      </svg>
    </div>
  );
}
