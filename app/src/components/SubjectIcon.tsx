import {
  Calculator,
  BookOpen,
  GraduationCap,
  FileText,
  Code2,
  Sunrise,
  Layers,
  Target,
  PenTool,
  FlaskConical,
  Languages,
  Brain,
  type LucideProps,
} from 'lucide-react';
import type { ComponentType } from 'react';

const ICON_MAP: Record<string, ComponentType<LucideProps>> = {
  Calculator,
  BookOpen,
  GraduationCap,
  FileText,
  Code2,
  Sunrise,
  Layers,
  Target,
  PenTool,
  FlaskConical,
  Languages,
  Brain,
};

export function SubjectIcon({ name, ...props }: { name: string } & LucideProps) {
  const Comp = ICON_MAP[name] ?? BookOpen;
  return <Comp {...props} />;
}
