import {
  Activity,
  ArrowLeftRight,
  BookOpen,
  House,
  Languages,
  LayoutDashboard,
  Link2,
  MessagesSquare,
  Mic,
  Plus,
  QrCode,
  Rocket,
  TriangleAlert,
  UserCheck,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { useMemo } from 'react';
import { renderTree } from '../render-tree.jsx';
import { roomReduce } from '../web-core.js';

// Icons are referenced by name from plain data files so the article modules stay
// renderer-free and can be unit tested with Node.
const ICONS = {
  Activity, ArrowLeftRight, BookOpen, House, Languages, LayoutDashboard, Link2,
  MessagesSquare, Mic, Plus, QrCode, Rocket, TriangleAlert, UserCheck, UserRound, UsersRound,
};

export function ArticleIcon({ name, size = 22 }) {
  const Component = ICONS[name] || BookOpen;
  return <Component size={size} aria-hidden="true" />;
}

export function GuideBlocks({ blocks }) {
  return useMemo(() => renderTree(roomReduce('guide', { blocks })), [blocks]);
}
