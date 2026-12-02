import type { Team } from '../../shared/types';
import { badgeHue, initials } from '../lib/format';

export default function TeamBadge({ team, size = 34 }: { team: Team; size?: number }) {
  if (team.logo) {
    return (
      <span className="badge" style={{ width: size, height: size }}>
        <img src={team.logo} alt="" width={size} height={size} loading="lazy" />
      </span>
    );
  }

  const hue = badgeHue(team.name);
  return (
    <span
      className="badge"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.34),
        background: `linear-gradient(145deg, hsl(${hue} 68% 42%), hsl(${(hue + 45) % 360} 62% 24%))`,
      }}
    >
      {initials(team.name)}
    </span>
  );
}
