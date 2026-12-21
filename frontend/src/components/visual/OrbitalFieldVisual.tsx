import { motion } from 'framer-motion'

/**
 * Pure geometric orbital field schematic — replaces pastoral clipart.
 * Labeled purely decorative (aria-hidden) with subtle animated scan sweep.
 */
export default function OrbitalFieldVisual() {
  return (
    <div className="orbital-visual" aria-hidden="true">
      <div className="orbital-grid" />
      <div className="orbital-sweep-beam" />
      <svg
        className="orbital-svg"
        viewBox="80 55 370 220"
        fill="none"
        preserveAspectRatio="xMidYMid meet"
      >
        {/* Topographic / contour bands */}
        <path
          d="M-30 265 C 90 220, 170 290, 295 245 C 395 208, 465 250, 550 220"
          stroke="rgba(56, 189, 248, 0.16)"
          strokeWidth="1.2"
        />
        <path
          d="M-30 295 C 110 250, 195 315, 315 270 C 420 230, 470 275, 550 248"
          stroke="rgba(52, 211, 153, 0.14)"
          strokeWidth="1.2"
        />
        <path
          d="M-30 220 C 70 185, 165 240, 275 195 C 380 152, 460 198, 550 175"
          stroke="rgba(148, 163, 184, 0.11)"
          strokeWidth="1"
          strokeDasharray="4 6"
        />

        {/* Stylized parcel outline (schematic illustration) */}
        <motion.polygon
          points="145,108 295,88 388,164 332,238 176,222"
          fill="rgba(52, 211, 153, 0.1)"
          stroke="#34d399"
          strokeWidth="2.2"
          initial={{ pathLength: 0, opacity: 0.4 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 1.2, ease: [0.23, 1, 0.32, 1] }}
        />

        {/* Highlighted inspection sub-zone (schematic) */}
        <motion.polygon
          points="272,118 358,158 318,214 256,192"
          fill="rgba(251, 191, 36, 0.16)"
          stroke="#fbbf24"
          strokeWidth="1.6"
          strokeDasharray="5 4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.55, duration: 0.6, ease: [0.23, 1, 0.32, 1] }}
        />

        {/* Corner survey nodes */}
        {[
          [145, 108],
          [295, 88],
          [388, 164],
          [332, 238],
          [176, 222],
        ].map(([cx, cy], i) => (
          <motion.circle
            key={i}
            cx={cx}
            cy={cy}
            r="4.5"
            fill="#0b0f14"
            stroke="#34d399"
            strokeWidth="2"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.25 + i * 0.08, duration: 0.3 }}
          />
        ))}

        {/* Orbital reticle */}
        <circle cx="308" cy="166" r="14" stroke="rgba(251,191,36,0.55)" strokeWidth="1" />
        <line x1="308" y1="146" x2="308" y2="186" stroke="rgba(251,191,36,0.45)" strokeWidth="1" />
        <line x1="288" y1="166" x2="328" y2="166" stroke="rgba(251,191,36,0.45)" strokeWidth="1" />
      </svg>
    </div>
  )
}
