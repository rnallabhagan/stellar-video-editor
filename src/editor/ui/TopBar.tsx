import type { ReactElement, ReactNode } from 'react';
import { Link } from '../temporary/router';
import { strings } from '../i18n/en';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import styles from './TopBar.module.css';

export type Crumb = { label: string; to?: string };

/**
 * The bar at the top of a page: logo (home link), where you are, and the
 * page's actions. By default (Home) the privacy promise, keyboard shortcuts
 * and settings.
 */
export function TopBar({
  crumbs,
  end,
  ruled = false,
}: {
  /** "Home › New edit": the last one is this page. */
  crumbs?: readonly Crumb[];
  /** The right side; leave out for Home's. */
  end?: ReactNode;
  /** A hairline under the bar (pages with a side panel). */
  ruled?: boolean;
}): ReactElement {
  return (
    <header className={ruled ? `${styles.bar} ${styles.ruled}` : styles.bar}>
      <div className={styles.start}>
        <Link to="/" className={styles.brand} aria-label={strings.topBar.home}>
          <Icon name="sparkle" className={styles.sparkle} />
          <span className={styles.wordmark}>{strings.wordmark}</span>
        </Link>
        {crumbs && crumbs.length > 0 ? <Breadcrumbs crumbs={crumbs} /> : null}
      </div>
      <div className={styles.actions}>{end ?? <HomeActions />}</div>
    </header>
  );
}

function Breadcrumbs({ crumbs }: { crumbs: readonly Crumb[] }): ReactElement {
  return (
    <nav aria-label={strings.topBar.breadcrumbs} className={styles.crumbs}>
      <ol>
        {crumbs.map((crumb, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={crumb.label}>
              {crumb.to && !last ? (
                <Link to={crumb.to} className={styles.crumbLink}>
                  {crumb.label}
                </Link>
              ) : (
                <span aria-current={last ? 'page' : undefined}>
                  {crumb.label}
                </span>
              )}
              {last ? null : (
                <Icon name="chevron" size={16} className={styles.chevron} />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** "🔒 Stays on this computer · nothing is uploaded" (the end part hides on narrow screens). */
export function PrivacyNote({
  text,
  more,
}: {
  text: string;
  more: string;
}): ReactElement {
  return (
    <p className={styles.privacy}>
      <Icon name="lock" size={14} />
      <span>
        {text}
        <span className={styles.privacyMore}>{more}</span>
      </span>
    </p>
  );
}

function HomeActions(): ReactElement {
  return (
    <>
      <PrivacyNote
        text={strings.topBar.privacy}
        more={strings.topBar.privacyMore}
      />
      <span className={styles.divider} aria-hidden="true" />
      <IconButton label={strings.topBar.shortcuts} shortcut="?">
        ?
      </IconButton>
      <IconButton label={strings.topBar.settings}>
        <Icon name="settings" />
      </IconButton>
    </>
  );
}
