import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ChartColumn,
  Check,
  Dices,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Ellipsis,
  Eye,
  EyeOff,
  RefreshCw,
  Download,
  Gamepad2,
  GripVertical,
  House,
  Images,
  Info,
  LayoutGrid,
  Library,
  List,
  ListOrdered,
  Lock,
  Minus,
  Pencil,
  Play,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Star,
  Tag,
  Trash2,
  TriangleAlert,
  Trophy,
  Upload,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import type { SVGProps } from "react";
import { cn } from "../../lib/utils";

/** ZETA's icon set: 24px grid, 2px stroke, round caps. Play and star are filled. */
export const icons = {
  home: House,
  library: Library,
  queue: ListOrdered,
  stats: ChartColumn,
  settings: Settings,
  play: Play,
  plus: Plus,
  minus: Minus,
  search: Search,
  star: Star,
  clock: Clock,
  check: Check,
  close: X,
  "chevron-left": ChevronLeft,
  "chevron-right": ChevronRight,
  "chevron-down": ChevronDown,
  "arrow-up": ArrowUp,
  "arrow-down": ArrowDown,
  more: Ellipsis,
  filter: SlidersHorizontal,
  grid: LayoutGrid,
  list: List,
  trophy: Trophy,
  controller: Gamepad2,
  edit: Pencil,
  trash: Trash2,
  drag: GripVertical,
  info: Info,
  warn: TriangleAlert,
  import: Upload,
  export: Download,
  lock: Lock,
  offline: WifiOff,
  discover: Compass,
  show: Eye,
  hide: EyeOff,
  refresh: RefreshCw,
  calendar: CalendarDays,
  tag: Tag,
  dice: Dices,
  screenshots: Images,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof icons;
const filled: ReadonlySet<IconName> = new Set(["play", "star"]);

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "ref"> {
  name: IconName;
  /** Pixel size. Default 20. */
  size?: number;
  /** Accessible name. Leave out for decorative icons (most are next to text). */
  label?: string;
}

export function Icon({ name, size = 20, label, className, ...props }: IconProps) {
  const Cmp = icons[name];
  return (
    <Cmp
      width={size}
      height={size}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill={filled.has(name) ? "currentColor" : "none"}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
      className={cn("shrink-0", className)}
      {...props}
    />
  );
}
