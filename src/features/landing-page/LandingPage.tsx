"use client";

import { AnnouncementBanner } from "@/features/landing-page/AnnouncementBanner";
import { HeroSection } from "@/features/landing-page/HeroSection";
import { HeroPropertySearch } from "./HeroPropertySearch";
import {homepageProjectSearchPath} from '@/lib/homepage-project-search';
import { QuickInquirySection } from "@/features/landing-page/QuickInquirySection";
import { PropertiesSection } from "@/features/landing-page/PropertiesSection";
import { PropertyManagementServices } from "./PropertyManagementServices";
import { PropertyManagementSections, PortfolioCallToAction } from "./PortfolioSections";

import styles from "./LandingPage.module.css";

import { useLandingProperties } from "@/features/landing-page/useLandingProperties";

const LandingPage = () => {
  const {
    navigate,
    properties,
    loading,
    loadingMore,
    hasMore,coverageIncomplete,
    selectedProjectCondition,
    setSelectedProjectCondition,
    budgetRange,
    setBudgetRange,
    observerTarget,
    sendingEnquiry,
    siteSettings,
    currentBannerIndex,
    setCurrentBannerIndex,
    searchQuery,
    setSearchQuery,
    searchType,
    setSearchType,
    selectedCategories,
    setSelectedCategories,
    isSearching,
    loadMoreProperties,
    handleEnquireProperty,
    getFilteredProperties,
  } = useLandingProperties();

  return (
    <>
      <AnnouncementBanner
        isAnnouncementActive={siteSettings.isAnnouncementActive}
        announcementText={siteSettings.announcementText}
      />

      <HeroSection
        heroTitle={siteSettings.heroTitle}
        heroSubtitle={siteSettings.heroSubtitle}
        quote={siteSettings.quote}
        bannerImages={siteSettings.bannerImages}
        currentBannerIndex={currentBannerIndex}
        setCurrentBannerIndex={setCurrentBannerIndex}
        onNavigate={navigate}
      />

      <section className={styles.discovery} aria-label="Property search and client enquiry">
        <div className={styles.discoveryGrid}>
          <section className={styles.searchColumn} aria-labelledby="homepage-property-search-title">
            <header className={styles.searchHeading}><span>FIND YOUR NEXT SPACE</span><h2 id="homepage-property-search-title">Property Search</h2></header>
      <HeroPropertySearch embedded onSearch={selection => {
        if(selection.projects){navigate(homepageProjectSearchPath(selection));return;}
if (selection.bhk || selection.structure) {
  const params = new URLSearchParams({
    type: selection.type,
    categories: selection.category,
  });

  if (selection.bhk)
    params.set('bhk', selection.bhk);

  if (selection.structure)
    params.set('structure', selection.structure);

  if (selection.location)
    params.set('q', selection.location);

  if (selection.condition)
    params.set('projectCondition', selection.condition);

  if (selection.minPrice)
    params.set('minPrice', String(selection.minPrice));

  if (selection.maxPrice !== undefined)
    params.set('maxPrice', String(selection.maxPrice));

  navigate('/properties?' + params.toString());
  return;
}
        setSearchType(selection.type);
        setSearchQuery(selection.location);
        setSelectedCategories(selection.category ? [selection.category] : []);
        setSelectedProjectCondition(selection.condition);
        setBudgetRange({min:selection.minPrice,max:selection.maxPrice??0,maxSet:selection.maxPrice!==undefined});
        // The existing landing search effect applies the new filters after this batch.
        document.getElementById("featured-properties")?.scrollIntoView({ block: "start" });
      }} />


          </section>
          <QuickInquirySection embedded />
        </div>
      </section>

      {coverageIncomplete&&<p role="status">Showing loaded property pages. Continue browsing for remaining listings; filters apply to loaded records. <button type="button" disabled={loadingMore} onClick={()=>void loadMoreProperties(true)}>Continue browsing server pages</button></p>}
      <PropertiesSection
        properties={properties}
        loading={loading}
        loadingMore={loadingMore}
        hasMore={hasMore}
        loadMoreProperties={loadMoreProperties}
        isSearching={isSearching}
        selectedCategories={selectedCategories}
        searchQuery={searchQuery}
        searchType={searchType}
        selectedProjectCondition={selectedProjectCondition}
        budgetRange={budgetRange}
        filteredCount={getFilteredProperties().length}
        sendingEnquiry={sendingEnquiry}
        handleEnquireProperty={handleEnquireProperty}
        observerTargetRef={observerTarget}
      />

      <PropertyManagementServices />

      <PropertyManagementSections />

      <PortfolioCallToAction />
    </>
  );
};

export default LandingPage;
