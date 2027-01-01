import { ReactNode } from 'react';
import { Avatar, Icon, Rail, RailItem, SideLabel, Sidebar, SidebarItem, SidebarNav, StatusBar, StatusItem } from '../components';
import { org, people, projects } from '../data';
import type { PageId } from '../App';

const railItems: RailItem[] = [
  { id: 'inbox', label: 'Inbox', icon: 'inbox', href: '#inbox', count: 2 },
  { id: 'board', label: 'Board', icon: 'square-kanban', href: '#board' },
  { id: 'settings', label: 'Settings', icon: 'settings', href: '#settings' },
  { id: 'gallery', label: 'Components', icon: 'component', href: '#gallery' },
];

export function AppRail({ current }: { current: PageId }) {
  return <Rail items={railItems} current={current} foot={<Avatar initials={people.ada.initials} hue={people.ada.hue} size="sm" />} />;
}

export function AppStatusBar({ children }: { children?: ReactNode }) {
  return (
    <StatusBar
      right={
        <span className="p-runloc" data-loc="local">
          <span className="p-status" />
          <Icon name="laptop" />
          <span className="p-runloc-kind">This Mac</span>
        </span>
      }
    >
      <StatusItem icon="cloud-check" tone="ok">
        Synced
      </StatusItem>
      {children}
    </StatusBar>
  );
}

export interface NavEntry {
  id: string;
  label: string;
  icon: string;
  count?: number;
  strong?: boolean;
}

export function WorkSidebar({ nav, current, onPick }: { nav: NavEntry[]; current: string; onPick: (id: string) => void }) {
  return (
    <Sidebar org={org} project={projects.yard}>
      <SidebarNav>
        {nav.map((n) => (
          <SidebarItem key={n.id} label={n.label} icon={n.icon} count={n.count} strong={n.strong} active={n.id === current} onPress={() => onPick(n.id)} />
        ))}
      </SidebarNav>
      <SideLabel>Projects</SideLabel>
      <SidebarNav>
        {Object.values(projects).map((p) => (
          <SidebarItem key={p.key} label={p.name} dot={p.hue} />
        ))}
      </SidebarNav>
    </Sidebar>
  );
}
