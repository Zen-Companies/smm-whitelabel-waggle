import { Fragment, type ReactNode } from "react";
import { BeeBody } from "@/components/app/bee";
import { PHOTOS_SHOWN, signLines, type Part, type Place, type Scene } from "./place";

// The drawings of "Show Waggle your business" (boards RDayShop and RDayPlaces, approved 17 Dec):
// a quiet street while nothing is read, then the place that fits the business, its lights on. Only
// a picture: nothing in it is tapped, and the list under it says the same, so screen readers skip
// it. Colours are `.place-art` in globals.css (light and dark). All in a 500×372 box, the ground at 320.

/** The drawing's line, and the one on things that stay light in both themes (photos, the note). */
const L = {
  stroke: "var(--pa-line)",
  strokeWidth: 2,
  strokeLinejoin: "round",
  strokeLinecap: "round",
} as const;
const D = { ...L, stroke: "#17140f" } as const;
const HONEY = "var(--honey)";
const EMPTY = "5 6";

type Spot = readonly [x: number, y: number];
interface Layout {
  sign: { x: number; y: number; w: number; h: number; size: number; color?: string };
  photos: readonly Spot[];
  photo: { w: number; h: number; hang: number };
  board: number;
  note: { x: number; y: number; scale: number };
  bee: Record<Part, Spot>;
}

const PHOTO = { w: 50, h: 62, hang: 18 };
const WINDOW: readonly Spot[] = [
  [110, 214],
  [170, 214],
  [230, 214],
];
const FRONT: Layout = {
  sign: { x: 98, y: 104, w: 288, h: 46, size: 24 },
  photos: WINDOW,
  photo: PHOTO,
  board: 432,
  note: { x: 350, y: 240, scale: 1 },
  bee: { sign: [402, 92], photos: [30, 160], board: [424, 206], note: [404, 184] },
};
const LAYOUT: Record<Place, Layout> = {
  shop: FRONT,
  salon: FRONT,
  clinic: { ...FRONT, sign: { x: 136, y: 104, w: 244, h: 46, size: 24 } },
  gym: { ...FRONT, photo: { ...PHOTO, hang: 38 } },
  van: {
    sign: { x: 74, y: 142, w: 212, h: 40, size: 22 },
    photos: [
      [84, 196],
      [155, 196],
      [226, 196],
    ],
    photo: { w: 50, h: 60, hang: 0 },
    board: 6,
    note: { x: 345, y: 184, scale: 0.62 },
    bee: { sign: [300, 76], photos: [12, 140], board: [8, 206], note: [380, 128] },
  },
  house: {
    sign: { x: 30, y: 264, w: 134, h: 40, size: 18 },
    photos: [
      [114, 190],
      [174, 190],
      [334, 190],
    ],
    photo: { w: 46, h: 60, hang: 0 },
    board: 432,
    note: { x: 276, y: 236, scale: 1 },
    bee: { sign: [38, 208], photos: [404, 180], board: [424, 206], note: [420, 120] },
  },
  desk: {
    sign: { x: 106, y: 182, w: 180, h: 84, size: 21, color: "#17140f" },
    photos: [
      [84, 78],
      [162, 84],
      [240, 78],
    ],
    photo: { w: 56, h: 66, hang: 0 },
    board: 432,
    note: { x: 274, y: 262, scale: 0.8 },
    bee: { sign: [44, 200], photos: [30, 124], board: [352, 60], note: [310, 218] },
  },
};
const BEE_START: Spot = [34, 78];

// --- Pieces every place shares --------------------------------------------------------------------

const Ground = () => <path d="M4 320H496" {...L} />;
const Spill = () => <path d="M92 320H300L326 352H66Z" fill="var(--pa-spill)" />;

function Sign({
  at,
  name,
  plate = true,
}: {
  at: Layout["sign"];
  name: string | null;
  plate?: boolean;
}) {
  const { x, y, w, h, color } = at;
  const { lines, size } = signLines(name ?? "", { width: w - 24, height: h, size: at.size });
  return (
    <>
      {plate && (
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          rx="8"
          fill="var(--pa-sign)"
          {...L}
          strokeDasharray={name ? undefined : EMPTY}
        />
      )}
      {name && (
        <text
          key={name}
          textAnchor="middle"
          className="place-new font-display"
          fontSize={size}
          fontWeight="600"
          fill={color ?? "var(--pa-name)"}
        >
          {lines.map((l, i) => (
            <tspan
              key={i}
              x={x + w / 2}
              y={y + h / 2 + size * 0.35 + (i - (lines.length - 1) / 2) * size * 1.1}
            >
              {l}
            </tspan>
          ))}
        </text>
      )}
    </>
  );
}

function Photos({ layout, urls, lit }: { layout: Layout; urls: readonly string[]; lit: boolean }) {
  const { w, h, hang } = layout.photo;
  return (
    <>
      {layout.photos.slice(0, PHOTOS_SHOWN).map(([x, y], i) =>
        urls[i] ? (
          <g key={i} className="place-new">
            {hang > 0 && <path d={`M${x + w / 2} ${y - hang}v${hang}`} {...D} strokeWidth="1.4" />}
            <rect x={x} y={y} width={w} height={h} fill="#fff" />
            <image
              href={urls[i]}
              x={x}
              y={y}
              width={w}
              height={h}
              preserveAspectRatio="xMidYMid slice"
            />
            <rect x={x} y={y} width={w} height={h} fill="none" {...D} />
          </g>
        ) : (
          <rect
            key={i}
            x={x}
            y={y}
            width={w}
            height={h}
            rx="3"
            fill="none"
            stroke={lit ? "var(--pa-frame-lit)" : "var(--pa-frame)"}
            strokeWidth="1.8"
            strokeDasharray="4 5"
          />
        ),
      )}
    </>
  );
}

const Prices = () => (
  <path
    className="place-new"
    d="M442 264h18M442 276h22M442 288h15M470 264h8M470 276h8M470 288h8"
    stroke="#f6c350"
    strokeWidth="2.4"
    strokeLinecap="round"
  />
);

/** The price board on the pavement: an outline until a price list or a file is read. */
function Board({ x, full }: { x: number; full: boolean }) {
  return (
    <g transform={`translate(${x - 432} 0)`}>
      <path d="M432 322l8-70h40l8 70" fill="none" {...L} />
      <rect
        x="434"
        y="250"
        width="52"
        height="58"
        rx="4"
        fill={full ? "var(--pa-board)" : "var(--page)"}
        {...L}
        strokeDasharray={full ? undefined : EMPTY}
      />
      {full && <Prices />}
    </g>
  );
}

function PinnedNote({ at }: { at: Layout["note"] }) {
  return (
    <g transform={`translate(${at.x} ${at.y}) rotate(-4) scale(${at.scale})`}>
      <g className="place-new">
        <rect x="-18" y="-18" width="36" height="36" rx="2" fill="#fff" {...D} />
        <path d="M-12-8h24M-12-1h24M-12 6h14" {...D} strokeWidth="1.6" />
        <circle cy="-17" r="3" fill={HONEY} stroke="#17140f" />
      </g>
    </g>
  );
}

/** The app's bee, its outline dark in both themes so it reads on lit windows; its head shows on both. */
const Bee = () => (
  <g transform="scale(1.75)" className="place-bee-ink">
    <BeeBody />
    <circle cx="20" cy="10" r="3" fill="var(--pa-line)" />
  </g>
);

/** Where the bee flew: over the roof, and behind everything, so it never crosses a name or a photo. */
function Trail({ from, to }: { from: Spot; to: Spot }) {
  const [x0, y0] = [from[0] + 20, from[1] + 14];
  const [x1, y1] = [to[0] + 20, to[1] + 14];
  const far = Math.abs(x1 - x0) > 150;
  const bend = far ? 2 * 36 - (y0 + y1) / 2 : Math.min(y0, y1) - 40;
  return (
    <path
      key={`${to}`}
      className="place-new"
      d={`M${x0} ${y0}Q${(x0 + x1) / 2 + (far ? 0 : 24)} ${bend} ${x1} ${y1}`}
      fill="none"
      stroke={HONEY}
      strokeWidth="2.4"
      strokeDasharray="1 7"
      strokeLinecap="round"
    />
  );
}

const Pot = () => <path d="M42 298h24l-3 22H45z" fill="var(--pa-wall2)" {...L} />;
const Flower = () => (
  <>
    <path d="M54 298V276M54 290c-9 0-12-5-12-10 8 0 12 4 12 10" fill="none" {...L} />
    <g fill="var(--pa-white)" {...L} strokeWidth="1.6">
      <circle cx="54" cy="261" r="6" />
      <circle cx="63" cy="268" r="6" />
      <circle cx="45" cy="268" r="6" />
      <circle cx="59" cy="277" r="6" />
      <circle cx="49" cy="277" r="6" />
      <circle cx="54" cy="270" r="5" fill={HONEY} />
    </g>
    <Pot />
  </>
);
const Plant = () => (
  <>
    <path
      d="M54 298c-20-4-22-20-18-32 12 4 18 16 18 32zM54 298c20-4 22-20 18-32-12 4-18 16-18 32zM54 296c-9-16-6-34 0-42 6 8 9 26 0 42z"
      fill="var(--pa-green)"
      {...L}
    />
    <Pot />
  </>
);

// --- A building with a shop window ---------------------------------------------------------------------

function Awning({ color }: { color: string }) {
  const at = (from: number, width: number, i: number) => from + (width * i) / 8;
  return (
    <>
      {Array.from({ length: 8 }, (_, i) => {
        const [a, b] = [at(92, 300, i), at(92, 300, i + 1)];
        const [c, d] = [at(74, 336, i), at(74, 336, i + 1)];
        return (
          <path
            key={i}
            d={`M${a} 158H${b}L${d} 188a${(d - c) / 2} 11 0 0 1${c - d} 0z`}
            fill={i % 2 ? "var(--pa-white)" : color}
            {...L}
          />
        );
      })}
    </>
  );
}

function Lamp({ x, lit }: { x: number; lit: boolean }) {
  return (
    <>
      <path d={`M${x} 70v12`} {...L} />
      <path d={`M${x - 13} 96c0-18 26-18 26 0z`} fill={lit ? HONEY : "var(--pa-wall2)"} {...L} />
    </>
  );
}

function Building({
  kind,
  scene,
}: {
  kind: "shop" | "salon" | "clinic" | "gym";
  scene: Scene | null;
}) {
  const lit = !!scene;
  const layout = LAYOUT[kind];
  const glass = lit ? "var(--pa-lit)" : "var(--pa-dim)";
  const top = kind === "gym" ? 176 : 196;
  return (
    <>
      {lit && <Spill />}
      <Ground />
      <path d="M78 320V84h328v236z" fill="var(--pa-wall)" {...L} />
      <path d="M68 84V70h348v14z" fill="var(--pa-wall2)" {...L} />
      {kind === "clinic" ? (
        <>
          <rect x="98" y="104" width="288" height="46" rx="8" fill="var(--pa-sign)" {...L} />
          <path d="M116 122h8v-8h9v8h8v9h-8v8h-9v-8h-8z" fill="var(--pa-green)" {...L} />
          <Sign at={layout.sign} name={scene?.name ?? null} plate={false} />
        </>
      ) : (
        <Sign at={layout.sign} name={scene?.name ?? null} />
      )}
      <Lamp x={162} lit={lit} />
      <Lamp x={322} lit={lit} />
      <rect x="98" y={top} width="194" height={300 - top} rx="4" fill={glass} {...L} />
      <Photos layout={layout} urls={scene?.photos ?? []} lit={lit} />
      <path
        d="M98 288h194"
        stroke={lit ? "var(--pa-frame-lit)" : "var(--pa-frame)"}
        strokeWidth="1.6"
      />
      <path d={`M314 320V${top}h72V320z`} fill="var(--pa-wall2)" {...L} />
      <rect x="325" y="208" width="50" height="66" rx="3" fill={glass} {...L} />
      <circle cx="378" cy="288" r="3" fill={HONEY} {...L} strokeWidth="1.4" />
      {kind === "shop" && (
        <>
          <Awning color={HONEY} />
          <Flower />
        </>
      )}
      {kind === "salon" && (
        <>
          <Awning color="var(--pa-rose)" />
          <path d="M50 245h28" {...L} />
          <rect x="30" y="214" width="20" height="62" fill="#fff" />
          <path
            d="M30 232l20-14M30 248l20-14M30 264l20-14M34 276l16-11"
            stroke="var(--pa-rose)"
            strokeWidth="5"
          />
          <rect x="30" y="214" width="20" height="62" fill="none" {...L} />
          <path d="M27 214h26M27 276h26" {...L} strokeWidth="4" />
          <circle cx="40" cy="206" r="7" fill={HONEY} {...L} />
        </>
      )}
      {kind === "clinic" && (
        <>
          <path
            d="M74 188v-14c0-8 6-12 14-12h308c8 0 14 4 14 12v14z"
            fill="var(--pa-green)"
            {...L}
          />
          <Plant />
        </>
      )}
      {kind === "gym" && (
        <>
          <path d="M202 48h80" {...L} strokeWidth="5" />
          {[188, 284].map((x) => (
            <rect key={x} x={x} y="28" width="12" height="40" rx="3" fill={HONEY} {...L} />
          ))}
          {[176, 296].map((x) => (
            <rect key={x} x={x} y="35" width="12" height="26" rx="3" fill={HONEY} {...L} />
          ))}
          <Plant />
        </>
      )}
    </>
  );
}

// --- A van, a house, a desk --------------------------------------------------------------------------

const VAN = "M60 292V146c0-10 6-16 16-16h236c10 0 16 4 22 12l44 62 48 14c8 3 12 8 12 16v58z";

function Van({ scene }: { scene: Scene | null }) {
  const lit = !!scene;
  return (
    <>
      {lit && <path d="M436 250L500 234V318L436 280z" fill="var(--pa-cone)" />}
      {lit && <Ground />}
      <path
        d="M96 116h150M96 104h150M116 104v12M146 104v12M176 104v12M206 104v12M110 116v14M232 116v14"
        fill="none"
        {...L}
      />
      <path d={VAN} fill="var(--pa-wall)" {...L} />
      <path d="M61 272h376" stroke={lit ? HONEY : "var(--pa-wall2)"} strokeWidth="10" />
      <path d={VAN} fill="none" {...L} />
      <path d="M300 292V130M318 224h14" fill="none" {...L} />
      <path d="M312 200v-54h10l38 54z" fill={lit ? "var(--pa-lit)" : "var(--pa-dim)"} {...L} />
      <path d="M438 238h-16v18h16z" fill={lit ? HONEY : "var(--pa-wall2)"} {...L} />
      <Sign at={LAYOUT.van.sign} name={scene?.name ?? null} />
      {scene && <Photos layout={LAYOUT.van} urls={scene.photos} lit={false} />}
      {[130, 372].map((x) => (
        <Fragment key={x}>
          <circle cx={x} cy="294" r="26" fill="#2a241a" {...L} />
          <circle cx={x} cy="294" r="11" fill="var(--pa-wall2)" {...L} />
        </Fragment>
      ))}
    </>
  );
}

function House({ scene }: { scene: Scene }) {
  const { photos, sign } = LAYOUT.house;
  return (
    <>
      <path d="M150 320H330L356 352H124Z" fill="var(--pa-spill)" />
      <Ground />
      <path d="M326 140V56h32v84z" fill="var(--pa-wall2)" {...L} />
      <path d="M96 320V160h300v160z" fill="var(--pa-wall)" {...L} />
      <path d="M74 168L246 52l172 116z" fill="var(--pa-roof)" {...L} />
      <circle cx="246" cy="124" r="17" fill="var(--pa-lit)" {...L} />
      <path d="M246 107v34M229 124h34" {...L} />
      {photos.map(([x, y]) => (
        <Fragment key={x}>
          <rect x={x} y={y} width="46" height="60" fill="var(--pa-lit)" {...L} />
          <path d={`M${x - 5} 252h56`} {...L} strokeWidth="4" />
        </Fragment>
      ))}
      {/* An empty window is just a lit window here. */}
      {scene.photos.length > 0 && (
        <Photos
          layout={{ ...LAYOUT.house, photos: photos.slice(0, scene.photos.length) }}
          urls={scene.photos}
          lit
        />
      )}
      <path d="M244 320V206c0-26 64-26 64 0v114z" fill={HONEY} {...L} />
      <circle cx="298" cy="266" r="3" fill="#17140f" />
      <path d="M22 322V248M16 254h152" {...L} strokeWidth="5" />
      <path d="M46 254v10M142 254v10" {...L} />
      <Sign at={sign} name={scene.name} />
    </>
  );
}

function Desk({ scene }: { scene: Scene }) {
  const { photos, sign } = LAYOUT.desk;
  return (
    <>
      <path d="M352 150L300 286H456L392 150z" fill="var(--pa-cone)" />
      <path d="M30 286h440v12H30z" fill="var(--pa-roof)" {...L} />
      <path d="M62 298v50M438 298v50" {...L} />
      <path d="M60 62C150 84 260 84 340 58" fill="none" {...L} />
      <Photos layout={LAYOUT.desk} urls={scene.photos} lit={false} />
      {photos.map(([x, y]) => (
        <rect key={x} x={x + 24} y={y - 10} width="8" height="14" rx="2" fill={HONEY} {...D} />
      ))}
      <rect x="96" y="172" width="200" height="104" rx="8" fill="var(--pa-wall2)" {...L} />
      <rect x="106" y="182" width="180" height="84" rx="3" fill="var(--pa-lit)" {...L} />
      <Sign at={sign} name={scene.name} plate={false} />
      <path d="M74 286l14-10h216l14 10z" fill="var(--pa-wall)" {...L} />
      <path d="M420 286h-44M398 286V196l-26-40" fill="none" {...L} />
      <path d="M340 160c-2-24 34-40 52-18z" fill={HONEY} {...L} />
      <path d="M336 286v-26h28v26zM364 266c12 0 12 14 0 14" fill="var(--pa-wall)" {...L} />
      <rect
        x="404"
        y="54"
        width="62"
        height="74"
        rx="4"
        fill={scene.board ? "var(--pa-board)" : "none"}
        {...L}
        strokeDasharray={scene.board ? undefined : EMPTY}
      />
      {scene.board && (
        <g transform="translate(-25 -185)">
          <Prices />
        </g>
      )}
    </>
  );
}

// --- The picture ----------------------------------------------------------------------------------------

/** Nothing read yet: a home, a shop and a van, their lights off. Which is theirs isn't known. */
function Street() {
  return (
    // Cut at the sides, like a street that goes on.
    <svg
      viewBox="-80 30 680 326"
      preserveAspectRatio="xMidYMax meet"
      className="block h-full w-full overflow-hidden"
    >
      <path d="M-130 320H700" {...L} />
      <g transform="translate(-282 64) scale(.8)">
        <path d="M96 320V160h300v160z" fill="var(--pa-wall)" {...L} />
        <path d="M74 168L246 52l172 116z" fill="var(--pa-wall2)" {...L} />
        <circle cx="246" cy="124" r="17" fill="var(--pa-dim)" {...L} />
        <path d="M214 320V216h64v104z" fill="var(--pa-wall2)" {...L} />
        <rect x="310" y="208" width="60" height="62" fill="var(--pa-dim)" {...L} />
      </g>
      <Building kind="shop" scene={null} />
      <Board x={432} full={false} />
      {/* Facing the shop, so the cab shows on a phone. */}
      <g transform="translate(856 64) scale(-.8 .8)">
        <Van scene={null} />
      </g>
      <path
        d="M54 194C20 160 24 120 48 104"
        fill="none"
        stroke={HONEY}
        strokeWidth="2.4"
        strokeDasharray="1 7"
        strokeLinecap="round"
      />
      <g transform={`translate(${BEE_START.join(" ")})`}>
        <g className="bee-bob">
          <Bee />
        </g>
      </g>
    </svg>
  );
}

const ART: Record<Place, (scene: Scene) => ReactNode> = {
  shop: (s) => <Building kind="shop" scene={s} />,
  salon: (s) => <Building kind="salon" scene={s} />,
  clinic: (s) => <Building kind="clinic" scene={s} />,
  gym: (s) => <Building kind="gym" scene={s} />,
  van: (s) => <Van scene={s} />,
  house: (s) => <House scene={s} />,
  desk: (s) => <Desk scene={s} />,
};

export function PlaceArt({ scene }: { scene: Scene | null }) {
  const layout = scene && LAYOUT[scene.place];
  const spot = scene && layout ? layout.bee[scene.at] : BEE_START;
  return (
    <div
      aria-hidden
      data-place={scene?.place ?? "street"}
      // The same height whatever it shows, so nothing under it jumps; to the edges of a phone.
      className="place-art -mx-4 h-[212px] sm:mx-0 sm:h-[280px] lg:h-[336px]"
    >
      {scene && layout ? (
        // Its own key: a new place comes closer, a new thing in the same one doesn't move it.
        <svg
          key={scene.place}
          viewBox="0 20 500 336"
          className="place-in block h-full w-full overflow-visible"
        >
          <Trail from={scene.from ? layout.bee[scene.from] : BEE_START} to={spot} />
          {ART[scene.place](scene)}
          {scene.place !== "desk" && <Board x={layout.board} full={scene.board} />}
          {scene.note && <PinnedNote at={layout.note} />}
          {/* It flies over when the next thing is read. */}
          <g className="place-bee" style={{ transform: `translate(${spot[0]}px, ${spot[1]}px)` }}>
            <Bee />
          </g>
        </svg>
      ) : (
        <Street />
      )}
    </div>
  );
}

// --- The four ways to add, and a link: small pictures in the same hand -----------------------------------

const ICONS = {
  photos: (
    <>
      <rect
        x="11"
        y="5"
        width="24"
        height="24"
        rx="3"
        transform="rotate(7 23 17)"
        fill="var(--pa-wall2)"
      />
      <rect x="5" y="10" width="25" height="25" rx="3" fill="var(--surface)" />
      <path d="M6 30l7-8 6 6 4-4 6 6" />
      <circle cx="22" cy="17" r="3" fill={HONEY} />
    </>
  ),
  file: (
    <>
      <path d="M9 4h15l8 8v24H9z" fill="var(--surface)" />
      <path d="M24 4v8h8" fill={HONEY} />
      <path d="M14 19h8M14 25h8M14 31h5M27 19h1M27 25h1M27 31h1" />
    </>
  ),
  words: (
    <>
      <path
        d="M5 8a4 4 0 0 1 4-4h22a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H18l-8 8v-8H9a4 4 0 0 1-4-4z"
        fill="var(--surface)"
      />
      <path d="M12 14v4M17 11v10M22 8.5v15M27 13v6" stroke={HONEY} strokeWidth="3" />
    </>
  ),
  ai: (
    <>
      <rect x="4" y="11" width="24" height="25" rx="4" fill="var(--surface)" />
      <path d="M10 20h12M10 26h12M10 32h7" />
      <path d="M29 3l2.4 6.6L38 12l-6.6 2.4L29 21l-2.4-6.6L20 12l6.6-2.4z" fill={HONEY} />
    </>
  ),
  link: (
    <path d="M17 23a6.5 6.5 0 0 0 9.5 0l5-5a6.6 6.6 0 0 0-9.5-9.5l-2 2M23 17a6.5 6.5 0 0 0-9.5 0l-5 5a6.6 6.6 0 0 0 9.5 9.5l2-2" />
  ),
} as const;

export function ThingIcon({ kind, size }: { kind: keyof typeof ICONS; size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden
      className="place-art shrink-0"
      fill="none"
      {...L}
      // About the same line whatever the size.
      strokeWidth={size < 30 ? 2.4 : 1.8}
    >
      {ICONS[kind]}
    </svg>
  );
}
