import {
  ArrowUpRight,
  BedDouble,
  Check,
  ChevronDown,
  Copy,
  Download,
  EllipsisVertical,
  Footprints,
  Heart,
  Link2,
  MessageSquare,
  Navigation,
  Plane,
  Plus,
  Search,
  Settings,
  TrainFront,
  Trash2,
  Users,
  X,
} from 'lucide-react';

// Crisp uniform-stroke icons aligned with Astryx (@astryxdesign/template-icons/lucide).
const P = { strokeWidth: 1.75, 'aria-hidden': true as const };

export const IPlane = () => <Plane {...P} />;
export const IBed = () => <BedDouble {...P} />;
export const INav = () => <Navigation {...P} />;
export const IMove = () => <EllipsisVertical {...P} />;
export const ITrash = () => <Trash2 {...P} />;
export const IPlus = () => <Plus {...P} />;
export const ISearch = () => <Search {...P} />;
export const IWalk = () => <Footprints {...P} />;
export const ITrain = () => <TrainFront {...P} />;
export const IGear = () => <Settings {...P} />;
export const ICheck = () => <Check {...P} />;
export const IChevronDown = () => <ChevronDown {...P} />;
export const ICopy = () => <Copy {...P} />;
export const Spinner = () => <span className="spinner" aria-hidden="true" />;
export const IUsers = () => <Users {...P} />;
export const IHeart = ({ filled = false }: { filled?: boolean }) => (
  <Heart {...P} fill={filled ? 'currentColor' : 'none'} />
);
export const IChat = () => <MessageSquare {...P} />;
export const ILink = () => <Link2 {...P} />;
export const IExternal = () => <ArrowUpRight {...P} />;
export const IDownload = () => <Download {...P} />;
/** close, dismiss and delete: the same X everywhere, not a typed × that each phone's font draws differently */
export const IX = () => <X {...P} />;
