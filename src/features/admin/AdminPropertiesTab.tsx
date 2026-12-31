"use client";
import {propertyPriceText, adminPropertyStatus} from '@/lib/property-presentation';
import {formatDisplayDate} from '@/lib/date-format';

import { useMemo, useState } from "react";
import { adminPropertyDirectory, propertyReviewStatus, visibleAdminProperties } from "@/lib/admin-property-directory";
import {matchesAdminPropertySection,type AdminPropertySection} from "@/lib/admin-property-views";
import {purposeLabel} from '@/lib/property-purpose';
import { Button } from "@/ui/button";
import { Building2, Loader2, ArrowUpRight } from "lucide-react";
import { Skeleton } from "@/ui/skeleton";
import { Property } from "@/services/propertyService";
import styles from "./AdminPropertiesTab.module.css";

interface AdminPropertiesTabProps {
  section?:AdminPropertySection;
  overview?:boolean;
  loading: boolean;
  properties: Property[];
  handleViewPropertyDetails: (propertyId: string) => void;
  loadingProperty: boolean;
  selectedProperty: Property | null;
}

export const AdminPropertiesTab = ({section='all',overview=false,loading,properties,handleViewPropertyDetails,loadingProperty,selectedProperty}:AdminPropertiesTabProps) => {
  const [filter,setFilter]=useState("all");
  const tab=section==='pending'?'pending':'all';
  const [search,setSearch]=useState('');
  const title={all:'All Properties',pending:'Pending Approvals',rented:'Rented Properties',available:'Available Properties',archived:'Archived Properties'}[section];
  const directory=useMemo(()=>adminPropertyDirectory(properties.filter(property=>matchesAdminPropertySection(property,section))),[properties,section]);
  const status=propertyReviewStatus;
  const states=Array.from(new Set(["pending_review","approved","rejected","changes_requested",...directory.all.map(status)]));
  const labels:Record<string,string>={pending_review:'Pending Review',approved:'Approved',rejected:'Rejected',changes_requested:'Changes Requested',unreviewed:'Unreviewed',private_management:'Private Management'};
  const label=(value:string)=>labels[value]||value.replaceAll('_',' ');
  const visible=visibleAdminProperties(directory,tab,filter).filter(p=>[p.title,p.buildingName,p.address,p.ownerName,p.id].some(value=>String(value||'').toLowerCase().includes(search.trim().toLowerCase())));
  return (
  <section className={styles.directory} aria-label={title}>
    <header className={styles.header}><div><span className={styles.kicker}>{overview?'LOADED PORTFOLIO':'PROPERTY DIRECTORY'}</span><h2>{overview?'Portfolio overview':title}</h2></div><span className={styles.count}>{directory.all.length} loaded properties</span></header>
    {!overview&&<div className={styles.toolbar}><label>Search properties<input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Name, address, owner or ID"/></label>
    {tab==='all'&&<label>Review status<select aria-label="Review status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All statuses</option>{states.map(state=><option key={state} value={state}>{label(state)} ({directory.all.filter(property=>status(property)===state).length})</option>)}</select></label>}</div>}
    {loading ? <div className={styles.skeletons}>{[1,2,3].map(i=><Skeleton key={i} className="h-24 w-full"/>)}</div> : visible.length===0 ? <div className={styles.empty}><Building2 size={28}/><p>{tab==='pending'?'No properties awaiting approval.':'No properties found.'}</p></div> :
    <div className={styles.tableScroll} role="region" aria-label={overview?'Portfolio overview':title} tabIndex={0}><table className={styles.table}><thead><tr><th scope="col">Property / Unit</th><th scope="col">Owner</th><th scope="col">Category / Purpose</th><th scope="col">Moderation</th><th scope="col">Property Status</th><th scope="col">Price / Rent</th><th scope="col">Agreement</th><th scope="col">Action</th></tr></thead><tbody>{visible.map(property=>{
      const reported=property.createdAs==='tenant'&&property.ownershipVerification!=='verified';
      const ownerName=reported?(property.reportedOwner?.personName||property.reportedOwner?.companyName||''):(property.ownerName||'');
      const unitMeta=[property.unitNumber,property.propertyType].filter(Boolean).join(' / ');
      const priceText=propertyPriceText(property);
      const displayPrice=priceText==='Price not recorded'?'':priceText;
      const [pricePrimary,...priceRest]=displayPrice?displayPrice.split(' · '):[''];
      const priceNote=priceRest.join(' · ');
      const propertyStatus=adminPropertyStatus(property);
      return <tr key={property.id}><td><strong>{property.buildingName||property.title||'Unnamed property'}</strong>{unitMeta&&<small>{unitMeta}</small>}</td>
      <td>{ownerName}{reported&&<small>Reported owner / Verification pending</small>}</td>
      <td>{property.propertyType||''}<small>{purposeLabel(property.listingType)}</small></td><td><span className={styles.status} data-status={status(property)}>{label(status(property))}</span></td>
      <td>{propertyStatus}</td><td>{pricePrimary}{priceNote&&<small>{priceNote}</small>}</td><td>{property.agreementEndDate?<><small>Until {formatDisplayDate(property.agreementEndDate)}</small>{property.agreementStatus?.replaceAll('_',' ')||''}</>:''}</td>
      <td><Button className={styles.action} variant="ghost" size="sm" onClick={()=>handleViewPropertyDetails(property.id)} disabled={loadingProperty} aria-label={`View details for ${property.title||property.id}`}>{loadingProperty&&selectedProperty?.id===property.id?<Loader2 className="h-4 w-4 animate-spin"/>:<ArrowUpRight size={16}/>}<span>Details</span></Button></td></tr>;
    })}</tbody></table></div>}


  </section>
);
};
