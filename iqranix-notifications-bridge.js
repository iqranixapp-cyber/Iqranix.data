
/*========================================================
  IQRANIX — ANDROID NOTIFICATIONS BRIDGE

  Connects the Capacitor Local Notifications
  plugin to the IQRANIX notifications system.
========================================================*/

"use strict";

import {
    LocalNotifications
} from "@capacitor/local-notifications";


/*========================================================
  EXPOSE NATIVE NOTIFICATIONS
========================================================*/

window.IqranixNativeNotifications =
    LocalNotifications;


/*========================================================
  ANNOUNCE PLUGIN AVAILABILITY
========================================================*/

window.dispatchEvent(
    new CustomEvent(
        "iqranixNativeNotificationsReady",
        {
            detail: {
                available: true
            }
        }
    )
);


console.log(
    "IQRANIX Android Notifications Bridge Ready."
);
