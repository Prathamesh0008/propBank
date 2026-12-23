export const PROPERTY_IMAGE_MAX_BYTES=20*1024*1024;
export const PROPERTY_IMAGE_TYPES=['image/jpeg','image/png','image/gif','image/webp'] as const;
export function propertyImageUploadIssue(type:unknown,size:unknown):string {
  if(!PROPERTY_IMAGE_TYPES.includes(type as typeof PROPERTY_IMAGE_TYPES[number]))return 'Choose a JPEG, PNG, GIF or WebP image.';
  if(typeof size!=='number'||!Number.isSafeInteger(size)||size<1||size>PROPERTY_IMAGE_MAX_BYTES)return 'Images must contain 1 byte to 20 MiB.';
  return '';
}
