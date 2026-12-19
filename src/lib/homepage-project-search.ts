export function homepageProjectSearchPath(selection:{location:string;category:string;bhk?:string;minPrice:number;maxPrice?:number}){
 const params=new URLSearchParams();if(selection.location)params.set('location',selection.location);if(selection.category)params.set('category',selection.category);if(selection.bhk)params.set('bhk',selection.bhk);if(selection.minPrice)params.set('min',String(selection.minPrice));if(selection.maxPrice!==undefined)params.set('max',String(selection.maxPrice));
 return '/projects'+(params.size?'?'+params.toString():'');
}
