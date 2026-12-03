"use client";

import React from "react";
import {purchasePricePresets,rentalPricePresets,pricePresetLabel,formatSearchPrice} from "@/lib/property-search-price";
import { Search, Filter } from "lucide-react";
import styles from "./SearchFilterSection.module.css";

interface SearchFilterSectionProps {
  hideIntro?: boolean;
  advancedOnly?: boolean;
  searchType: string;
  setSearchType: (val: string) => void;
  searchQuery: string;
  setSearchQuery: (val: string) => void;
  selectedCategories: string[];
  handleCategoryToggle: (categoryId: string) => void;
  setSelectedCategories: (categories: string[]) => void;
  selectedProjectCondition: string;
  setSelectedProjectCondition: (val: string) => void;
  budgetRange: { min: number; max: number; maxSet?:boolean };
  setBudgetRange: (range: { min: number; max: number; maxSet?:boolean }) => void;
  clearFilters: () => void;
  handleSearch: () => void;
}

export const SearchFilterSection: React.FC<SearchFilterSectionProps> = ({
  hideIntro = false,
  advancedOnly = false,
  searchType, setSearchType, searchQuery, setSearchQuery, selectedCategories,
  handleCategoryToggle, setSelectedCategories, selectedProjectCondition,
  setSelectedProjectCondition, budgetRange, setBudgetRange, clearFilters, handleSearch,
}) => {
  const hasFilters = Boolean(searchQuery.trim() || selectedCategories.length || selectedProjectCondition || budgetRange.min || budgetRange.max || budgetRange.maxSet || (searchType !== "all"));
  const categoryOptions = [
    { value: "residential", label: "Residential" },
    { value: "commercial", label: "Commercial" },
    { value: "industrial", label: "Industrial" },
  ];
  const budgets=(searchType==='rent'?rentalPricePresets:purchasePricePresets).map(value=>({value,label:pricePresetLabel(value)}));
  const [showAdvanced, setShowAdvanced] = React.useState(false);
  return (
    <section id="find-property" className={`${styles.section} ${advancedOnly ? styles.compact : ""}`} aria-labelledby="property-search-heading">
      <div className={styles.shell}>
        {hideIntro ? <h2 id="property-search-heading" className={styles.srOnly}>Search available properties</h2> : <div className={styles.intro}>
          <div><p className={styles.kicker}>Find your place</p><h2 id="property-search-heading">A home that <em>feels right.</em></h2></div>
          <p>Explore available spaces, compare what matters and enquire when you find a fit.</p>
        </div>}
        <div className={styles.searchPanel}>
          <div className={styles.primarySearch}>
            <div className={styles.modeTabs} role="group" aria-label="Listing type">
              {[{value:"all",label:"All"},{value:"buy",label:"Buy"},{value:"rent",label:"Rent"}].map(item =>
                <button key={item.value} type="button" className={searchType === item.value ? styles.activeMode : styles.mode} aria-pressed={searchType === item.value} onClick={() => { setSearchType(item.value); setBudgetRange({min:0,max:0}); }}>{item.label}</button>
              )}
            </div>
            {!advancedOnly && <div className={styles.searchInputWrap}>
              <Search aria-hidden="true" size={20}/>
              <label className={styles.srOnly} htmlFor="landing-search-location">Location, project or property</label>
              <input id="landing-search-location" type="search" value={searchQuery} onChange={(e)=>setSearchQuery(e.target.value)} onKeyDown={(e)=> {if(e.key==="Enter")handleSearch();}} placeholder="Search location, project or property" />
            </div>}
            <button className={styles.searchButton} type="button" onClick={handleSearch}>{advancedOnly ? "Apply filters" : "Explore properties"} <Search size={18} aria-hidden="true"/></button>
          </div>
          <div className={styles.filterRow}>
            <div className={styles.categoryControls} aria-label="Property categories" role="group">
              <button type="button" aria-pressed={selectedCategories.length===0} className={selectedCategories.length===0?styles.selectedChip:styles.chip} onClick={()=>setSelectedCategories([])}>All spaces</button>
              {categoryOptions.map(category => <button type="button" key={category.value} aria-pressed={selectedCategories.includes(category.value)} className={selectedCategories.includes(category.value)?styles.selectedChip:styles.chip} onClick={()=>handleCategoryToggle(category.value)}>{category.label}</button>)}
            </div>
            {!advancedOnly && <button type="button" className={styles.advancedToggle} aria-expanded={showAdvanced} aria-controls="landing-advanced-filters" onClick={()=>setShowAdvanced(x=>!x)}><Filter size={17} aria-hidden="true"/> More filters <span>{showAdvanced ? "−" : "+"}</span></button>}
          </div>
          {(advancedOnly || showAdvanced) && <div className={styles.advanced} id="landing-advanced-filters">
            <div className={styles.field}><label htmlFor="landing-condition">Project status</label><select id="landing-condition" value={selectedProjectCondition} onChange={(e)=>setSelectedProjectCondition(e.target.value)}><option value="">All projects</option><option value="New Project">New project</option><option value="Ready Project">Ready project</option><option value="Preleased">Preleased</option></select></div>
            <div className={styles.field}><label htmlFor="landing-budget-min">{searchType==='rent'?'Starting Monthly Rent':'Starting Price'}</label><select id="landing-budget-min" value={budgetRange.min} onChange={(e)=>setBudgetRange({min:Number(e.target.value),max:0,maxSet:false})}><option value={0}>{searchType==='rent'?'Any Rent':'Any Price'}</option>{budgetRange.min>0&&!budgets.some(b=>b.value===budgetRange.min)&&<option value={budgetRange.min}>{formatSearchPrice(budgetRange.min)}</option>}{budgets.map(b=><option key={b.value} value={b.value}>{b.label}</option>)}</select></div>
          </div>}
          {hasFilters && <div className={styles.activeFilters}><span>Filters selected</span><button type="button" onClick={clearFilters}>Clear all <span aria-hidden="true">×</span></button></div>}
        </div>
      </div>
    </section>
  );
};
