// Which notifications may appear as a card in the Dynamic Island? (pure: no
// gi:// import, so node can test it.)
//
// The island used to show every notification the shell received. GNOME's own
// banners follow the user's choices (Do Not Disturb, "no banners" for one
// application, low-priority messages); the island has to follow the same
// ones, or it is noisier than the shell it replaces. Urgent notifications go
// through all of them, as in the shell.
//
//   urgency          0 low, 1 normal, 2 high, 3 critical (MessageTray.Urgency)
//   doNotDisturb     org.gnome.desktop.notifications show-banners is false
//   sourceBanners    the application's own "show banners" switch (undefined when unknown)

export const URGENCY_LOW = 0;
export const URGENCY_CRITICAL = 3;

export function shouldShowNotice({urgency = 1, doNotDisturb = false, sourceBanners = undefined} = {}) {
    if (urgency >= URGENCY_CRITICAL)
        return true;
    if (doNotDisturb || sourceBanners === false)
        return false;
    return urgency > URGENCY_LOW;
}
