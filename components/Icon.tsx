import { Moon, Snowflake, Sprout, Star, Sun, type LucideProps } from 'lucide-react';
import type { IconName } from '@/lib/data';

const MAP = { snow: Snowflake, sprout: Sprout, sun: Sun, moon: Moon, star: Star };

/** Maps the data's icon keys (seasons, shifts) to Lucide icons. */
export function Icon({ name, ...rest }: { name: IconName } & LucideProps) {
  const C = MAP[name];
  return <C aria-hidden {...rest} />;
}
