import { Tab } from './ui/TabBar';

declare global {
    interface Window {
        electronBrowser?: {
            navigate: (url: string) => Promise<{ success: boolean }>;
            goBack: () => Promise<{ success: boolean }>;
            goForward: () => Promise<{ success: boolean }>;
            reload: () => Promise<{ success: boolean }>;
            getURL: () => Promise<{ url: string }>;
            updateLayout: (panelWidth: number, toolbarHeight?: number) => Promise<{ success: boolean }>;
            setToolbarHeight?: (height: number) => Promise<{ success: boolean }>;
            toggleDevTools: () => Promise<{ success: boolean; isOpen?: boolean }>;
            createTab: (url?: string) => Promise<{ success: boolean; tabId: string }>;
            closeTab: (tabId: string) => Promise<{ success: boolean }>;
            switchTab: (tabId: string) => Promise<{ success: boolean }>;
            reorderTabs?: (tabIds: string[]) => Promise<{ success: boolean }>;
            reopenClosedTab?: () => Promise<{ success: boolean; tabId?: string }>;
            switchNextTab?: () => Promise<{ success: boolean }>;
            switchPreviousTab?: () => Promise<{ success: boolean }>;
            switchTabByIndex?: (index: number) => Promise<{ success: boolean }>;
            getTabList: () => Promise<{ tabs: Tab[]; activeTabId: string | null }>;
            detectBrowsers: () => Promise<{ success: boolean; browsers?: any[] }>;
            importBrowserData: (profile: any) => Promise<{ success: boolean; data?: any; error?: string }>;
            listProviderModels: (provider?: string) => Promise<{ success: boolean; provider?: string; models?: any[]; error?: string }>;
            getSettings: () => Promise<{ success: boolean; settings?: any; error?: string }>;
            updateSettings: (settings: any) => Promise<{ success: boolean; settings?: any; error?: string }>;
            onTabsUpdated: (callback: (data: { tabs: Tab[]; activeTabId: string | null }) => void) => () => void;
            onTabUpdated: (callback: (data: { id: string; url: string; title: string; favicon?: string }) => void) => () => void;
            onTabMessagesUpdated: (callback: (data: { tabId: string; messages: any[] }) => void) => () => void;
            onTabLoading: (callback: (data: { tabId: string; isLoading: boolean }) => void) => () => void;
            sendChat: (text: string) => Promise<{ success: boolean; error?: string }>;
            abortAgent: () => Promise<{ success: boolean }>;
            checkCDP: () => Promise<{ connected: boolean }>;
            getAgentStatus: () => Promise<{ busy: boolean; mode: string }>;
            onAgentStatus: (callback: (data: { busy?: boolean; mode?: string; lastAction?: string; progress?: { type?: string; phase?: string } }) => void) => () => void;
            onCdpStatus: (callback: (data: { connected: boolean }) => void) => () => void;
            onPermissionRequest: (callback: (data: any) => void) => () => void;
            resolvePermission: (requestId: string, approved: boolean) => Promise<{ success: boolean }>;
            platform?: string;
            isMac?: boolean;
        };
    }
}

export { };
