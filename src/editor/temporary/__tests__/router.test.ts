import { createMemoryNavigator, matchPath } from '../router';

describe('temporary router', () => {
  it('matches whole paths with params', () => {
    expect(matchPath('/edit/:id', '/edit/42')).toEqual({
      params: { id: '42' },
    });
    expect(matchPath('/edit/:id', '/edit/42/speed')).toBeNull();
    expect(matchPath('/edit/:id/speed', '/edit/42/speed')).toEqual({
      params: { id: '42' },
    });
    expect(matchPath('/new/making', '/new')).toBeNull();
  });

  it('pushes, replaces and goes back without touching window.history', () => {
    const before = window.history.length;
    const nav = createMemoryNavigator('/edit/1');
    const seen: string[] = [];
    nav.subscribe(() => seen.push(nav.state.location.pathname));
    nav.navigate('/edit/1/speed', { state: { tool: 'speed' } });
    expect(nav.state.location).toEqual({
      pathname: '/edit/1/speed',
      state: { tool: 'speed' },
    });
    nav.navigate(-1);
    nav.navigate('/edit/2', { replace: true });
    nav.navigate(-1); // nothing before the first entry
    expect(seen).toEqual(['/edit/1/speed', '/edit/1', '/edit/2']);
    expect(window.history.length).toBe(before);
    expect(window.location.pathname).toBe('/');
  });
});
