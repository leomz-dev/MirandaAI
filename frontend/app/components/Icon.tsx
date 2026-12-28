import { HouseLineIcon } from "@phosphor-icons/react/dist/csr/HouseLine";
import { FolderOpenIcon } from "@phosphor-icons/react/dist/csr/FolderOpen";
import { SwatchesIcon } from "@phosphor-icons/react/dist/csr/Swatches";
import { InvoiceIcon } from "@phosphor-icons/react/dist/csr/Invoice";
import { UserCircleIcon } from "@phosphor-icons/react/dist/csr/UserCircle";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { BookOpenIcon } from "@phosphor-icons/react/dist/csr/BookOpen";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ImageSquareIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { RulerIcon } from "@phosphor-icons/react/dist/csr/Ruler";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { BlueprintIcon } from "@phosphor-icons/react/dist/csr/Blueprint";
import { WallIcon } from "@phosphor-icons/react/dist/csr/Wall";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { ArrowsLeftRightIcon } from "@phosphor-icons/react/dist/csr/ArrowsLeftRight";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { LampPendantIcon } from "@phosphor-icons/react/dist/csr/LampPendant";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { FilePdfIcon } from "@phosphor-icons/react/dist/csr/FilePdf";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { ArrowsVerticalIcon } from "@phosphor-icons/react/dist/csr/ArrowsVertical";
import { LightbulbIcon } from "@phosphor-icons/react/dist/csr/Lightbulb";
import { TelevisionIcon } from "@phosphor-icons/react/dist/csr/Television";
import { DoorIcon } from "@phosphor-icons/react/dist/csr/Door";
import { DresserIcon } from "@phosphor-icons/react/dist/csr/Dresser";

const icons = {
  home: HouseLineIcon,
  grid: FolderOpenIcon,
  box: SwatchesIcon,
  file: InvoiceIcon,
  users: UserCircleIcon,
  settings: GearSixIcon,
  guide: BookOpenIcon,
  plus: PlusIcon,
  arrow: ArrowRightIcon,
  back: ArrowLeftIcon,
  search: MagnifyingGlassIcon,
  check: CheckIcon,
  image: ImageSquareIcon,
  ruler: RulerIcon,
  clock: ClockIcon,
  close: XIcon,
  camera: CameraIcon,
  room: BlueprintIcon,
  wall: WallIcon,
  floor: StackIcon,
  swap: ArrowsLeftRightIcon,
  edit: PencilSimpleIcon,
  trash: TrashIcon,
  ceiling: LampPendantIcon,
  zoom: MagnifyingGlassPlusIcon,
  pdf: FilePdfIcon,
  warning: WarningIcon,
  height: ArrowsVerticalIcon,
  light: LightbulbIcon,
  screen: TelevisionIcon,
  door: DoorIcon,
  furniture: DresserIcon,
} as const;

export type IconName = keyof typeof icons;

type IconProps = {
  name: IconName;
  size?: number;
  className?: string;
  weight?: "regular" | "duotone" | "fill";
};

export function Icon({ name, size = 20, className, weight = "regular" }: IconProps) {
  const Glyph = icons[name];
  return <Glyph size={size} weight={weight} className={className} aria-hidden="true" focusable="false" />;
}

