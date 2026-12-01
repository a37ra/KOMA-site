import {
  Award,
  BookOpen,
  Crown,
  Eye,
  Flame,
  Heart,
  Layers,
  Library,
  Lock,
  Moon,
  Skull,
  Sparkles,
  Swords,
  Wind,
} from "lucide-react";

export const STORY_ACHIEVEMENT_ICONS: Array<{
  id: string;
  label: string;
  labelEn: string;
}> = [
  { id: "sparkles", label: "Звезда / Открытие", labelEn: "Star / Discovery" },
  { id: "skull", label: "Череп / Драма", labelEn: "Skull / Drama" },
  { id: "swords", label: "Клинки / Битва", labelEn: "Blades / Battle" },
  { id: "heart", label: "Сердце / Чувства", labelEn: "Heart / Emotion" },
  { id: "eye", label: "Тайна / Улика", labelEn: "Mystery / Clue" },
  { id: "moon", label: "Луна / Ночь", labelEn: "Moon / Night" },
  { id: "crown", label: "Корона / Триумф", labelEn: "Crown / Triumph" },
  { id: "flame", label: "Пламя / Кульминация", labelEn: "Flame / Climax" },
  { id: "wind", label: "Ветер / Свобода", labelEn: "Wind / Freedom" },
];

export function isCustomAchievementImageUrl(icon?: string): boolean {
  if (!icon) return false;
  return (
    icon.startsWith("/") ||
    icon.startsWith("http://") ||
    icon.startsWith("https://") ||
    icon.startsWith("data:image/")
  );
}

export function AchievementIcon({
  icon,
  locked = false,
  className = "h-4 w-4",
}: {
  icon?: string;
  locked?: boolean;
  className?: string;
}) {
  if (locked) {
    return <Lock className={className} />;
  }
  if (isCustomAchievementImageUrl(icon)) {
    return (
      <img
        src={icon}
        alt=""
        loading="lazy"
        className={`rounded-sm object-cover ${className}`}
      />
    );
  }
  switch (icon) {
    case "skull":
      return <Skull className={className} />;
    case "swords":
      return <Swords className={className} />;
    case "crown":
      return <Crown className={className} />;
    case "heart":
      return <Heart className={className} />;
    case "eye":
      return <Eye className={className} />;
    case "moon":
      return <Moon className={className} />;
    case "flame":
      return <Flame className={className} />;
    case "wind":
      return <Wind className={className} />;
    case "book":
      return <BookOpen className={className} />;
    case "layers":
      return <Layers className={className} />;
    case "library":
      return <Library className={className} />;
    case "sparkles":
      return <Sparkles className={className} />;
    default:
      return <Award className={className} />;
  }
}
