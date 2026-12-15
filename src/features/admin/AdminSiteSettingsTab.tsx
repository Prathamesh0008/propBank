"use client";
import styles from "./AdminSiteSettingsTab.module.css";

import React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ui/card";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import AdminHeroBanners from "./AdminHeroBanners";
import { Skeleton } from "@/ui/skeleton";
import { SiteSettings } from "./AdminTypes";

interface AdminSiteSettingsTabProps {
  loading: boolean;
  siteSettings: SiteSettings;
  setSiteSettings: React.Dispatch<React.SetStateAction<SiteSettings>>;
  savingSettings: boolean;
  uploadingBanner: boolean;
  pendingBannerImages: string[];
  handleUpdateSiteSettings: () => void;
  handleBannerImageUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleRemoveBannerImage: (indexToRemove: number, isPending: boolean) => void;
}

export const AdminSiteSettingsTab = ({
  loading,
  siteSettings,
  setSiteSettings,
  savingSettings,
  uploadingBanner,
  pendingBannerImages,
  handleUpdateSiteSettings,
  handleBannerImageUpload,
  handleRemoveBannerImage
}: AdminSiteSettingsTabProps) => {
  return (
    <Card className={styles.settings}>
      <CardHeader>
        <CardTitle>Site Settings</CardTitle>
        <CardDescription>
          Manage dynamic content displayed on the homepage - Quote, Hero Text, and Announcements
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-4">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Quote Field */}
            <div className="space-y-2">
              <label className="text-sm font-medium">
                Homepage Quote
                <span className="text-muted-foreground ml-2 font-normal">
                  (Shown above Manage Property and Visit Planner cards)
                </span>
              </label>
              <input
                type="text"
                value={siteSettings.quote}
                onChange={(e) => setSiteSettings({ ...siteSettings, quote: e.target.value })}
                placeholder="Enter quote text..."
                className={`${styles.input} w-full px-3 py-2`}
              />
              <p className="text-xs text-muted-foreground">
                Current: "{siteSettings.quote}"
              </p>
            </div>

            {/* Hero Title */}
            <div className="space-y-2">
              <label className="text-sm font-medium">
                Hero Title
                <span className="text-muted-foreground ml-2 font-normal">
                  (Main heading on homepage)
                </span>
              </label>
              <input
                type="text"
                value={siteSettings.heroTitle || ""}
                onChange={(e) => setSiteSettings({ ...siteSettings, heroTitle: e.target.value })}
                placeholder="Enter hero title..."
                className={`${styles.input} w-full px-3 py-2`}
              />
            </div>

            {/* Hero Subtitle */}
            <div className="space-y-2">
              <label className="text-sm font-medium">
                Hero Subtitle
                <span className="text-muted-foreground ml-2 font-normal">
                  (Sub-heading below the main title)
                </span>
              </label>
              <input
                type="text"
                value={siteSettings.heroSubtitle || ""}
                onChange={(e) => setSiteSettings({ ...siteSettings, heroSubtitle: e.target.value })}
                placeholder="Enter hero subtitle..."
                className={`${styles.input} w-full px-3 py-2`}
              />
            </div>

            {/* Announcement Text */}
            <div className="space-y-2">
              <label className="text-sm font-medium">
                Announcement Text
                <span className="text-muted-foreground ml-2 font-normal">
                  (Optional banner announcement)
                </span>
              </label>
              <input
                type="text"
                value={siteSettings.announcementText || ""}
                onChange={(e) => setSiteSettings({ ...siteSettings, announcementText: e.target.value })}
                placeholder="Enter announcement text (leave empty to hide)..."
                className={`${styles.input} w-full px-3 py-2`}
              />
            </div>

            {/* Announcement Active Toggle */}
            <div className="flex items-center space-x-2">
              <Checkbox
                id="announcement-active"
                checked={siteSettings.isAnnouncementActive || false}
                onCheckedChange={(checked) =>
                  setSiteSettings({ ...siteSettings, isAnnouncementActive: checked === true })
                }
              />
              <label htmlFor="announcement-active" className="text-sm font-medium">
                Show Announcement Banner
              </label>
            </div>

            <AdminHeroBanners />

            {/* Save Button */}
            <div className="pt-4 border-t">
              <Button
                onClick={handleUpdateSiteSettings}
                disabled={savingSettings}
                className="w-full sm:w-auto"
              >
                {savingSettings ? (
                  uploadingBanner ? "Uploading images..." : "Saving..."
                ) : (
                  pendingBannerImages.length > 0
                    ? `Save Settings & Upload ${pendingBannerImages.length} Image(s)`
                    : "Save Settings"
                )}
              </Button>
            </div>

            {/* Preview Section */}
            <div className="pt-4 border-t">
              <h4 className="text-sm font-medium mb-3">Preview</h4>
              <div className="bg-gray-50 rounded-lg p-4 space-y-2">
                <p className="font-bold text-lg">{siteSettings.heroTitle}</p>
                <p className="text-muted-foreground">{siteSettings.heroSubtitle}</p>
                <div className="pt-2 border-t mt-2">
                  <p className="text-muted-foreground italic">"{siteSettings.quote}"</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
