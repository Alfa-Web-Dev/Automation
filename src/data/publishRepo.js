// Publishing only exists in the cloud (Google backend). On this device alone there is nothing to publish to.
import { cloudEnabled } from '../auth.js';
import { cloudPublish } from './cloudRepo.js';

export const publishingAvailable = () => cloudEnabled();

export const listAccounts = () => cloudPublish.accounts();
export const saveAccount = (p) => cloudPublish.saveAccount(p);
export const removeAccount = (id) => cloudPublish.removeAccount(id);
export const checkAccount = (id) => cloudPublish.checkAccount(id);
export const getAutomation = () => cloudPublish.automation();
export const setAutomation = (enabled) => cloudPublish.setAutomation(enabled);
export const setAutoDraft = (enabled) => cloudPublish.setAutoDraft(enabled);
export const getAnalytics = (brandId) => cloudPublish.analytics(brandId);
export const refreshAnalytics = (brandId) => cloudPublish.refreshAnalytics(brandId);
export const publishNow = (id) => cloudPublish.publishNow(id);
export const setMedia = (id, itemId) => cloudPublish.setMedia(id, itemId);
export const resolveUncertain = (id, outcome) => cloudPublish.resolve(id, outcome);
export const listNotifications = () => cloudPublish.notifications();
export const markNotificationsRead = () => cloudPublish.markRead();

// What the owner should see for a post's publishing state.
export function publishInfo(d) {
  switch (d.publishStatus) {
    case 'published': return { label: 'Published', tone: 'approved' };
    case 'publishing': return { label: 'Publishing now', tone: 'pending' };
    case 'failed': return { label: 'Failed', tone: 'rejected' };
    case 'uncertain': return { label: 'Check needed', tone: 'rejected' };
    case 'missed': return { label: 'Missed', tone: 'rejected' };
    case 'blocked': return { label: 'Blocked', tone: 'rejected' };
    case 'unsupported': return { label: 'Not automated yet', tone: 'pending' };
    case 'retry': return { label: 'Will retry', tone: 'pending' };
    default: return { label: 'Waiting', tone: 'pending' };
  }
}
