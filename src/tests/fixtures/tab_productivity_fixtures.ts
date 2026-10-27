import type { ProfileContext } from '../../profiles/schemas';

export const commonProfileFixture: ProfileContext = {
  id: 'profile-a',
  name: 'Common',
  partition: 'persist:profile-a',
  isDefault: true,
  status: 'active',
};

export const secondProfileFixture: ProfileContext = {
  id: 'profile-b',
  name: 'Second',
  partition: 'persist:profile-b',
  isDefault: false,
  status: 'active',
};

export const privateProfileFixture: ProfileContext = {
  id: 'profile-private',
  name: 'Private',
  partition: 'private:profile-private',
  isDefault: false,
  status: 'active',
};

export function tabProductivityFixture() {
  return {
    windows: [
      { id: 'window-a', profile: commonProfileFixture, tabs: ['tab-a1', 'tab-a2'] },
      { id: 'window-b', profile: commonProfileFixture, tabs: ['tab-b1'] },
      { id: 'window-other-profile', profile: secondProfileFixture, tabs: ['tab-b2'] },
      { id: 'window-private', profile: privateProfileFixture, tabs: ['private-tab'] },
    ],
    agentBusy: false,
    popupOwnerTabId: 'tab-a1',
    destroyedTargetTabId: 'tab-b1',
    persistedUrls: ['https://example.com/a', 'https://example.com/b'],
  };
}
