/** The ids PanelTabs gives a tab and the panel it controls. */
export const tabId = (prefix: string, id: string): string =>
  `${prefix}-tab-${id}`;
export const tabPanelId = (prefix: string): string => `${prefix}-panel`;
