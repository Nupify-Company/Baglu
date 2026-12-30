import { adminNavigation, routes, type NavigationItem } from '@/config/navigation';
import { ActiveLink } from './active-link';
import { Disclosure } from './disclosure';
import { Icon } from './icon';
import styles from './shell.module.css';

type Destination = (typeof adminNavigation)[keyof typeof adminNavigation][number];

function navigationLink(key: Destination) {
  const item: NavigationItem = routes[key];
  return (
    <ActiveLink key={key} item={item} className={styles.link}>
      <Icon name={key} />
      {item.mobileLabel ? (
        <>
          <span className="hidden md:inline">{item.label}</span>
          <span className="md:hidden">{item.mobileLabel}</span>
        </>
      ) : (
        item.label
      )}
    </ActiveLink>
  );
}

export function AdminNavigation() {
  return (
    <nav aria-label="Administração" className={styles.navigation}>
      <div className={styles.bar}>
        {adminNavigation.primary.map(navigationLink)}
        <Disclosure
          className={styles.more}
          label="Mais"
          trigger={
            <>
              <span aria-hidden="true">•••</span>Mais
            </>
          }
        >
          {adminNavigation.secondary.map(navigationLink)}
        </Disclosure>
      </div>
    </nav>
  );
}
