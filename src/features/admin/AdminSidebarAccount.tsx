"use client";

import { useEffect, useState } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ChevronsUpDown, LogOut, ShieldCheck, UserRound } from "lucide-react";
import { Link } from "@/lib/navigation";
import { useAuth } from "@/contexts/AuthContext";
import styles from "./AdminPortal.module.css";

interface AdminSidebarAccountProps {
  onNavigate?: () => void;
}

/**
 * Permanently accessible Admin account trigger & upward-opening menu
 * inside the Obsidian Slate sidebar footer. Reuses existing AuthContext
 * identity and sign-out flow without extra API calls.
 */
export function AdminSidebarAccount({ onNavigate }: AdminSidebarAccountProps) {
  const { user, signOut } = useAuth();
  const [avatarFailed, setAvatarFailed] = useState(false);

  const photoURL = user?.photoURL || "";
  useEffect(() => {
    setAvatarFailed(false);
  }, [photoURL]);

  if (!user) return null;

  const displayName = user.displayName?.trim() || "Administrator";
  const email = user.email?.trim() || "";
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "AD";

  const handleLogout = async () => {
    try {
      await signOut();
      onNavigate?.();
    } catch {
      /* AuthContext exposes the recovery state. */
    }
  };

  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <button
          type="button"
          className={styles.accountTrigger}
          aria-label={`Account menu for ${displayName}`}
        >
          <span className={styles.accountAvatar} aria-hidden="true">
            {photoURL && !avatarFailed ? (
              <img
                src={photoURL}
                alt=""
                className={styles.accountAvatarImg}
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              initials
            )}
          </span>
          <span className={styles.accountMeta}>
            <span className={styles.accountName}>{displayName}</span>
            {email && <span className={styles.accountEmail}>{email}</span>}
          </span>
          <ChevronsUpDown size={15} className={styles.accountChevron} aria-hidden="true" />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className={styles.accountMenu}
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
        >
          <Menu.Label className={styles.accountMenuLabel}>
            <p className={styles.accountMenuName}>{displayName}</p>
            {email && <span className={styles.accountMenuDetail}>{email}</span>}
          </Menu.Label>
          <Menu.Separator className={styles.accountMenuSeparator} />
          <Menu.Item asChild>
            <Link
              to="/my-account"
              className={styles.accountMenuItem}
              onClick={() => onNavigate?.()}
            >
              <UserRound size={15} aria-hidden="true" />
              My account
            </Link>
          </Menu.Item>
          <Menu.Item asChild>
            <Link
              to="/admin"
              className={styles.accountMenuItem}
              onClick={() => onNavigate?.()}
            >
              <ShieldCheck size={15} aria-hidden="true" />
              Admin Panel
            </Link>
          </Menu.Item>
          <Menu.Separator className={styles.accountMenuSeparator} />
          <Menu.Item
            className={`${styles.accountMenuItem} ${styles.accountMenuLogout}`}
            onSelect={() => {
              void handleLogout();
            }}
          >
            <LogOut size={15} aria-hidden="true" />
            Log out
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
