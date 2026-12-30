export type NavigationItem = {
  label: string;
  mobileLabel?: string;
  href: string;
  exact?: boolean;
};

export const routes = {
  overview: { label: 'Visão geral', mobileLabel: 'Início', href: '/', exact: true },
  products: { label: 'Produtos', href: '/products' },
  inventory: { label: 'Estoque', href: '/inventory' },
  finance: { label: 'Financeiro', href: '/finance' },
  appearance: { label: 'Aparência da vitrine', mobileLabel: 'Aparência', href: '/appearance' },
  settings: { label: 'Configurações', mobileLabel: 'Ajustes', href: '/settings' },
  profile: { label: 'Meu perfil', href: '/profile' },
} satisfies Record<string, NavigationItem>;

export const adminNavigation = {
  primary: ['overview', 'products', 'inventory'],
  secondary: ['finance', 'appearance', 'settings'],
} as const satisfies Record<string, readonly (keyof typeof routes)[]>;

export function isRouteActive(pathname: string, { href, exact }: NavigationItem) {
  return pathname === href || (!exact && pathname.startsWith(href + '/'));
}

export function loginDestination(next?: string | string[]) {
  return Object.values(routes).find(({ href }) => href === next)?.href ?? routes.overview.href;
}
