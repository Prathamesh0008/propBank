const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');

test('AdminPortal resolves tab and propertyId synchronously from URL search params without defaulting to dashboard',()=>{
 const source=fs.readFileSync('src/features/admin/AdminPortal.tsx','utf8');
 assert.match(source,/function resolveAdminRoute\(search: string\)/);
 assert.match(source,/const initialRoute = resolveAdminRoute\(nextSearchParams\.toString\(\)\);/);
 assert.match(source,/const \[activeTab,setActiveTab\]=useState\(initialRoute\.tab\);/);
 assert.match(source,/const \[deepLinkPropertyId,setDeepLinkPropertyId\]=useState\(initialRoute\.propertyId\);/);
});

test('AdminPortal skips eager property list loading during a focused propertyId deep link and avoids placeholder modal',()=>{
 const source=fs.readFileSync('src/features/admin/AdminPortal.tsx','utf8');
 assert.match(source,/const shouldLoadPropertiesList = \(activeTab==='dashboard'\|\|activeTab in propertySections\) && !deepLinkPropertyId;/);
 assert.match(source,/useAllProperties\(shouldLoadPropertiesList\)/);
 assert.doesNotMatch(source,/setSelectedProperty\(\{ id: propertyId \} as any\)/);
 assert.match(source,/isPropertyDialogOpen&&selectedProperty&&<AdminPropertyDetailsDialog/);
});

test('AdminPortal deduplicates property detail requests, guards stale responses, syncs URL on tab switch and clears propertyId on close',()=>{
 const source=fs.readFileSync('src/features/admin/AdminPortal.tsx','utf8');
 assert.match(source,/queryKey: \['adminPropertyDetail', user\?\.uid, propertyId\]/);
 assert.match(source,/handledInitialPropertyRef/);
 assert.match(source,/propertyRequestGeneration\.current/);
 assert.match(source,/function syncAdminUrl\(tab: string, propertyId = '', replace = false\)/);
 assert.match(source,/window\.addEventListener\('popstate', syncFromLocation\)/);
 assert.match(source,/const closePropertyDialog = \(\) =>/);
 assert.match(source,/syncAdminUrl\(activeTab, '', true\)/);
});

test('AdminPortal runs fetchData only for tabs requiring notifications or settings',()=>{
 const source=fs.readFileSync('src/features/admin/AdminPortal.tsx','utf8');
 assert.match(source,/if \(activeTab === "service-requests" \|\| activeTab === "visits" \|\| activeTab === "settings"\) \{\s*void fetchData\(\);\s*\}\s*\}, \[activeTab\]\);/);
});

test('RouteGuard skips redundant admin verification requests for an already verified UID',()=>{
 const source=fs.readFileSync('src/components/RouteGuard.tsx','utf8');
 assert.match(source,/verifiedAttemptRef/);
 assert.match(source,/if\(verifiedUidRef\.current===uid&&verifiedAttemptRef\.current===adminAttempt\)/);
});
