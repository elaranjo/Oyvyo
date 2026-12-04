/* Experimental only: no browser authorization is implied. */
function combineReviews(left,right) {
 const allowed=['supported','contradicted','uncertain'];
 if (!allowed.includes(left)||!allowed.includes(right)) throw new Error('Invalid review verdict');
 if(left==='contradicted'||right==='contradicted')return 'contradicted';
 if(left==='supported'&&right==='supported')return 'supported';
 return 'uncertain';
}
module.exports={combineReviews};
