
/* =========================================================
   IQRANIX — SHARED FOLLOW SERVICE
   Firebase SDK 12.17.1

   Single relationship source of truth:
   follows/{followerUid}/following/{targetUid}

   Features:
   - Real-time Follow status
   - Real-time following list
   - Duplicate-follow protection
   - Transaction-based Follow / Unfollow
   - Consistent relationship data across pages
========================================================= */

import { db } from "./firebase-config.js";

import {
    doc,
    collection,
    onSnapshot,
    runTransaction,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


export function getFollowingRef(followerUid, targetUid) {
    return doc(
        db,
        "follows",
        followerUid,
        "following",
        targetUid
    );
}


/* =========================================================
   WATCH ONE FOLLOW RELATIONSHIP
========================================================= */

export function subscribeToFollowing(
    followerUid,
    targetUid,
    callback,
    onError = console.error
) {
    if (!followerUid || !targetUid || followerUid === targetUid) {
        callback(false);
        return () => {};
    }

    return onSnapshot(
        getFollowingRef(followerUid, targetUid),
        snapshot => callback(snapshot.exists()),
        onError
    );
}


/* =========================================================
   WATCH ALL ACCOUNTS FOLLOWED BY A USER
========================================================= */

export function subscribeToFollowingList(
    followerUid,
    callback,
    onError = console.error
) {
    if (!followerUid) return () => {};

    const followingCollection = collection(
        db,
        "follows",
        followerUid,
        "following"
    );

    return onSnapshot(
        followingCollection,
        snapshot => {
            callback(
                snapshot.docs.map(item => item.id)
            );
        },
        onError
    );
}


/* =========================================================
   FOLLOW / UNFOLLOW

   The transaction reads the relationship first.
   This prevents duplicate relationships when multiple
   pages or rapid taps attempt the same operation.
========================================================= */

export async function setFollowing(
    followerUid,
    targetUid,
    shouldFollow
) {
    if (
        !followerUid ||
        !targetUid ||
        followerUid === targetUid
    ) {
        throw new Error("Invalid follow request.");
    }

    const relationshipRef = getFollowingRef(
        followerUid,
        targetUid
    );

    const followerUserRef = doc(
        db,
        "users",
        followerUid
    );

    const targetUserRef = doc(
        db,
        "publicProfiles",
        targetUid
    );

    return runTransaction(db, async transaction => {
        const relationship = await transaction.get(
            relationshipRef
        );

        if (shouldFollow) {
            if (relationship.exists()) {
                return true;
            }

            const followerSnapshot = await transaction.get(
                followerUserRef
            );

            const targetSnapshot = await transaction.get(
                targetUserRef
            );

            if (
                !followerSnapshot.exists() ||
                !targetSnapshot.exists()
            ) {
                throw new Error("The member account could not be found.");
            }

            const targetProfile = targetSnapshot.data();
            if (
                targetProfile.disabled === true ||
                targetProfile.deleted === true
            ) {
                throw new Error("TARGET_UNAVAILABLE");
            }

            transaction.set(relationshipRef, {
                followerUid,
                followingUid: targetUid,
                createdAt: serverTimestamp()
            });

            return true;
        }

        if (relationship.exists()) {
            transaction.delete(relationshipRef);
        }

        return false;
    });
}
