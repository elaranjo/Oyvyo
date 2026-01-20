import { Tab } from './ui/TabBar';

declare global {
    interface Window {
        electron?: {
            ipcRenderer: {
                invoke(channel: string, ...args: any[]): Promise<any>;
            };
        };
        electronBrowser?: {
            navigate: (url: string) => Promise<{ success: boolean }>;
            goBack: () => Promise<{ success: boolean }>;
            goForward: () => Promise<{ success: boolean }>;
            reload: () => Promise<{ success: boolean }>;
            getURL: () => Promise<{ url: string }>;
            setBounds: (bounds: { x: number; y: number; width: number; height: number }) => Promise<{ success: boolean }>;
            updateLayout: (panelWidth: number) => Promise<{ success: boolean }>;
            openDevTools: () => Promise<{ success: boolean }>;
            closeDevTools: () => Promise<{ success: boolean }>;
            toggleDevTools: () => Promise<{ success: boolean; isOpen?: boolean }>;
            show: () => Promise<{ success: boolean }>;
            hide: () => Promise<{ success: boolean }>;
            createTab: (url?: string) => Promise<{ success: boolean; tabId: string }>;
            closeTab: (tabId: string) => Promise<{ success: boolean }>;
            switchTab: (tabId: string) => Promise<{ success: boolean }>;
            getTabList: () => Promise<{ tabs: Tab[]; activeTabId: string | null }>;
            getTabMessages: (tabId: string) => Promise<{ messages: any[] }>;
            addTabMessage: (tabId: string, message: any) => Promise<{ success: boolean }>;
            clearTabMessages: (tabId: string) => Promise<{ success: boolean }>;
            detectBrowsers: () => Promise<{ success: boolean; browsers?: any[] }>;
            importBrowserData: (profile: any) => Promise<{ success: boolean; data?: any; error?: string }>;
            onTabsUpdated: (callback: (data: { tabs: Tab[]; activeTabId: string | null }) => void) => () => void;
            onTabUpdated: (callback: (data: { id: string; url: string; title: string }) => void) => () => void;
            onTabMessagesUpdated: (callback: (data: { tabId: string; messages: any[] }) => void) => () => void;
        };
    }
}

export { };
