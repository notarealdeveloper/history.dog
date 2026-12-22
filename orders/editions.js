// A separate named Orders instance shares the press's providers and payment
// rules. Each receipt freezes the exact pair of private, content-addressed PDFs.
import books from './editions.json' with {type:'json'};
import {available, day, id, mode, requireThat, secret, today} from './config.js';

function edition(book) {
  requireThat(typeof book==='string' && Object.hasOwn(books,book),400,'Choose a book.');
  return books[book];
}

function approval(store,book) {
  return 'approved/'+mode(store.env)+'/'+edition(book).revision;
}
export function catalog(store) {
  const entries=Object.entries(books);
  return {
    mode:mode(store.env),
    ordering:!!store.env.BOOKS && available(store.env) && !store.settings().paused &&
      entries.every(([key])=>store.setting(approval(store,key))),
    books:entries.map(([id,{title,draft,format,pages,revision}])=>({id,title,draft,format,pages,revision}))
  };
}

function record(store,book,quantity,request) {
  const {title,draft,format,sku,revision,pages,cover,files}=edition(book);
  const key='ld-'+id();
  return {id:key,number:'LD-'+key.slice(3,11).toUpperCase(),token:secret(),request,
    config:{book,title,draft,format,sku,quantity,revision},mode:mode(store.env),
    pages,cover,editionFiles:files,r2:true,printable:true,status:'ready',
    date:today(),created:Date.now(),expires:Date.now()+2*day,message:'Ready for a shipping quote.'};
}

export async function checkFiles(store,order) {
  for(const file of Object.values(order.editionFiles)) {
    const object=await store.env.BOOKS.head(fileKey(file));
    requireThat(object && object.size===file.size,503,'The print files are unavailable.');
  }
}
export const fileKey = file=>'editions/'+file.sha256+'.pdf';

// Production PDF checks are independent of Stripe and of sale approval.
// The printer can retrieve this temporary pair only during validation.
export async function preflight(store,book) {
  const order=record(store,book,1,id());
  await checkFiles(store,order);
  order.expires=Date.now()+10*60000;
  await store.wake(60000);
  try {
    await store.fulfill.validate(order,store.preflight);
    return {book,pages:order.pages,printer:'production',validation:order.validation};
  } finally {
    store.sql.exec('DELETE FROM orders WHERE id=?',order.id);
  }
}

// Only the publisher asks Lulu to normalize an edition. Don't make every
// customer wait for the same large PDFs, or reuse approvals across accounts.
export async function approve(store,book) {
  const order=record(store,book,1,id());
  await checkFiles(store,order);
  await store.wake(60000);
  await store.fulfill.validate(order);
  store.set(approval(store,book),JSON.stringify(order.validation));
  return {book,pages:order.pages,mode:order.mode,validation:order.validation};
}

export async function start(store,{book,quantity,revision,requestId}) {
  const spec=edition(book);
  requireThat(revision===spec.revision,409,'A new edition is available. Refresh this page.');
  requireThat(Number.isInteger(quantity) && quantity>=1 && quantity<=25,400,'Choose 1 to 25 copies.');
  requireThat(catalog(store).ordering,503,'Ordering is currently closed.');
  const order=record(store,book,quantity,requestId);
  await checkFiles(store,order);
  const prior=store.rows('WHERE request=?',requestId)[0];
  if(prior) {
    requireThat(prior.expires===null || prior.expires>Date.now(),409,'Start a new order.');
    requireThat(JSON.stringify(prior.config)===JSON.stringify(order.config),409,'Start a new order for this selection.');
    return prior;
  }
  order.validation=JSON.parse(store.setting(approval(store,book)));
  order.printKey=secret();
  store.save(order);
  await store.wake(60000);
  return order;
}
