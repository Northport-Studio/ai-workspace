import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform } from 'react-native';
import {
  Activity, ArrowLeft, AtSign, Bell, Bot, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown,
  Circle, CircleAlert, CircleCheck, CircleDashed, CircleDot, CircleX, Clock, Cloud, Copy, Ellipsis, File, FileImage,
  FileText, Filter, Flag, Folder, FolderGit2, Frame, GitBranch, GitPullRequest, Hand, Hash, Inbox, Info, Key, Laptop,
  LayoutDashboard, LayoutGrid, Link, ListChecks, LoaderCircle, LogOut, Menu, MessageSquare, MessagesSquare, Minus,
  Moon, OctagonAlert, Paperclip, Pencil, Pin, Play, Plus, RefreshCw, Search, Send, Server, Settings, Share, Sparkles,
  Star, Sun, Tag, TestTube, Trash2, TriangleAlert, User, Users, Workflow, X, Zap,
  type LucideIcon,
} from 'lucide-react-native';
import { iconSize, iconStroke, motion, type ObjectType } from '../../../../tokens';
import { useTheme } from '../theme';

// Same names as the sprite ids in assets/icons/icons.svg (without "i-"). Add a line when a screen needs a new one.
const icons = {
  activity: Activity, 'arrow-left': ArrowLeft, 'at-sign': AtSign, bell: Bell, bot: Bot, check: Check,
  'check-check': CheckCheck, 'chevron-down': ChevronDown, 'chevron-left': ChevronLeft, 'chevron-right': ChevronRight,
  'chevrons-up-down': ChevronsUpDown, circle: Circle, 'circle-alert': CircleAlert, 'circle-check': CircleCheck,
  'circle-dashed': CircleDashed, 'circle-dot': CircleDot, 'circle-x': CircleX, clock: Clock, cloud: Cloud, copy: Copy,
  ellipsis: Ellipsis, file: File, 'file-image': FileImage, 'file-text': FileText, filter: Filter, flag: Flag, folder: Folder,
  'folder-git-2': FolderGit2, frame: Frame, 'git-branch': GitBranch, 'git-pull-request': GitPullRequest, hand: Hand,
  hash: Hash, inbox: Inbox, info: Info, key: Key, laptop: Laptop, 'layout-dashboard': LayoutDashboard,
  'layout-grid': LayoutGrid, link: Link, 'list-checks': ListChecks, 'loader-circle': LoaderCircle, 'log-out': LogOut,
  menu: Menu, 'message-square': MessageSquare, 'messages-square': MessagesSquare, minus: Minus, moon: Moon,
  'octagon-alert': OctagonAlert, paperclip: Paperclip, pencil: Pencil, pin: Pin, play: Play, plus: Plus,
  'refresh-cw': RefreshCw, search: Search, send: Send, server: Server, settings: Settings, share: Share,
  sparkles: Sparkles, star: Star, sun: Sun, tag: Tag, 'test-tube': TestTube, 'trash-2': Trash2,
  'triangle-alert': TriangleAlert, user: User, users: Users, workflow: Workflow, x: X, zap: Zap,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof icons;
export type IconSize = keyof typeof iconSize;

export const objectIcon: Record<ObjectType, IconName> = {
  issue: 'circle-dot', doc: 'file-text', file: 'file-image', message: 'message-square', prototype: 'frame',
  person: 'user', run: 'activity', test: 'test-tube',
};

export type IconProps = { name: IconName; size?: IconSize | number; tint?: ObjectType; spin?: boolean; color?: string };

export function Icon({ name, size = 'md', tint, spin, color }: IconProps) {
  const { palette } = useTheme();
  const Glyph = icons[name];
  const px = typeof size === 'number' ? size : iconSize[size];
  const stroke = tint ? palette.object[tint] : color ?? palette.text2;
  const glyph = <Glyph size={px} color={stroke} strokeWidth={iconStroke.md} />;
  if (!spin) return glyph;
  return <Spin>{glyph}</Spin>;
}

function Spin({ children }: { children: React.ReactNode }) {
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(turn, { toValue: 1, duration: motion.base * 8, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }),
    );
    loop.start();
    return () => loop.stop();
  }, [turn]);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return <Animated.View style={{ transform: [{ rotate }] }}>{children}</Animated.View>;
}
