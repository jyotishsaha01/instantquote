import assert from "node:assert/strict";
import { test } from "node:test";
import { capabilityRevision, pricingCapabilities, recommendedCapabilities, type LibraryCapability } from "../src/domain/pricing-capabilities.ts";
import { configuredPricingAccess, existingPricingAccess, pricingRestriction } from "../src/domain/pricing-entitlements.ts";
import { groupPrefix, libraryConfiguration, projectedSellingRate, publicPricingLibrary, type LibraryRule } from "../src/domain/pricing-library.ts";
import { standardPricing } from "../src/domain/pricing-model.ts";
import { draftConfiguration, quoteDraft } from "../src/domain/quote-draft.ts";
import { enquiryEstimate } from "../src/domain/quote-enquiry.ts";
import { publicationError } from "../src/domain/quote-publication.ts";
import type { Field, Quote } from "../src/domain/quote.ts";

function rule<C extends LibraryCapability>(capability: C, parameters: Record<string, unknown>) {
  return { id: capability, capability, revision: 1, enabled: true, taxable: true, name: capability, ...parameters } as LibraryRule;
}
function numeric(id: string, rate = 0): Field {
  return { id, label: id, kind: "quantity", required: true, rate, options: [] };
}
function selected(id: string, options: [string, number][]): Field {
  return { id, label: id, kind: "select", required: true, rate: 0, options: options.map(([id,cents]) => ({ id,label:id,cents })) };
}
function extra(id: string, rate: number): Field {
  return { id, label:id, kind: "checkbox", required: false, rate, options: [] };
}
const quoteWith = (rules: LibraryRule[], fields: Field[] = [], base = 0): Quote => ({
  industry: "cleaning", title: "Fictional estimate", currency: "USD", logo: "", color: "#225642", business: "Fictional service",
  fields, pricing: { base, minimum: 0, surcharge: 0, discount: 0 },
  pricingModel: { ...standardPricing(), library: { version: 1, rules } },
});
const draft = (quote: Quote) => quoteDraft(quote, quote.currency);

test("PC21 and PC22 use each graduated band and enforce the pre-tax cap before VAT or tips", () => {
  const quote = quoteWith([rule("PC21",{ field: "units", bands: [{from:0,rate:1000},{from:9000,rate:800}] })], [numeric("units",5000)]);
  for (const [units, total] of [["0",0],["9",9000],["10",9800],["15",13800]] as const) {
    assert.equal(enquiryEstimate(quote, { units })?.totalCents, total);
  }
  assert.equal(publicationError(draft(quote)), null);
  const invalid = quoteWith([rule("PC21",{ field:"units", bands:[{from:0,rate:1000},{from:9000,rate:800}] })],
    [{ ...numeric("units"), measure: { unit: "items", step: 1000, tiers: [{from:0,rate:1000}] } }]);
  assert.match(publicationError(draft(invalid)) ?? "", /graduated bands/);
  const cap = quoteWith([rule("PC22",{cap:50000})], [numeric("hours",10000)]);
  assert.equal(enquiryEstimate(cap,{ hours:"8" })?.totalCents,50000);
  assert.equal(enquiryEstimate(cap,{ hours:"2" })?.totalCents,20000);
  cap.pricingModel!.taxes = [{ id:"vat", name:"VAT", mode:"exclusive", value:2000 }];
  cap.pricingModel!.tip = { fixed:[500], percentages:[], customMaximum:0 };
  const priced = enquiryEstimate(cap,{ hours:"8", __tip:"fixed:500" })!;
  assert.equal(priced.totalCents,60500);
  assert.equal(priced.lineItems.reduce((sum,line) => sum + line.cents,0),60500);
  cap.pricing.minimum = 51000;
  assert.match(publicationError(draft(cap)) ?? "", /at least the minimum/);
});

test("PC23 prices appointments per visit and PC24 replaces the selected standalone extras", () => {
  const options = [["weekly",2000],["fortnightly",1500],["monthly",1000],["once",0]] as const;
  const freq = quoteWith([rule("PC23",{ field:"frequency", choices:options.map(([option,value]) => ({ option,value,mode:"discount" })) })],
    [selected("frequency",options.map(([id]) => [id,500]))],15000);
  for (const [frequency,total] of [["weekly",12000],["fortnightly",12750],["monthly",13500],["once",15000]] as const) {
    assert.equal(enquiryEstimate(freq,{frequency})?.totalCents,total);
  }
  const bundle = quoteWith([rule("PC24",{ field:"bundle", components:["a","b","c"], price:22000 })],
    [extra("bundle",100),extra("a",12000),extra("b",10000),extra("c",6000)]);
  const separate = enquiryEstimate(bundle,{ bundle:false,a:true,b:true,c:true })!;
  assert.equal(separate.totalCents,28000);
  const bundled = enquiryEstimate(bundle,{ bundle:true,a:true,b:true,c:true })!;
  assert.equal(bundled.totalCents,22000);
  assert.equal(separate.totalCents! - bundled.totalCents!,6000);
  assert.deepEqual(bundled.answers.map(({ fieldId }) => fieldId),["bundle"]);
  assert.equal(enquiryEstimate(bundle,{ bundle:true })?.totalCents,22000);
  bundle.pricingModel!.library!.rules.push(rule("PC24",{ id:"overlap", field:"b", components:["a"], price:3000 }));
  assert.match(publicationError(draft(bundle)) ?? "", /distinct bundle/);
});

test("PC25 and PC26 derive exact selling rates, while private inputs cannot be saved", () => {
  assert.equal(projectedSellingRate("PC25",10000,3000),13000);
  assert.equal(projectedSellingRate("PC26",10000,2000),12500);
  assert.equal(projectedSellingRate("PC26",10000,10000),null);
  assert.equal(projectedSellingRate("PC25",-1,3000),null);
  assert.equal(projectedSellingRate("PC26",100000000,9999),null);
  const projected = quoteWith([rule("PC25",{ sellingRate:13000 })]);
  assert.equal(enquiryEstimate(projected,{})?.totalCents,13000);
  assert.equal(draftConfiguration(draft(projected)),true);
  const rejected = quoteWith([rule("PC25",{ sellingRate:13000, cost:10000, markup:3000 })]);
  assert.equal(draftConfiguration(draft(rejected)),false);
});

test("PC27 matrices reject duplicate pairs and missing cells instead of guessing a price", () => {
  const quote = quoteWith([rule("PC27",{ row:"vehicle",column:"service",cells:[{row:"suv",column:"premium",price:22000}] })],
    [selected("vehicle",[["suv",1000],["car",0]]),selected("service",[["premium",2000]])]);
  assert.equal(enquiryEstimate(quote,{vehicle:"suv",service:"premium"})?.totalCents,22000);
  assert.equal(enquiryEstimate(quote,{vehicle:"car",service:"premium"}),null);
  assert.equal(publicationError(draft(quote)),null);
  const duplicate = quoteWith([rule("PC27",{ row:"vehicle",column:"service",cells:[{row:"suv",column:"premium",price:22000},
    {row:"suv",column:"premium",price:6000}] })],quote.fields);
  assert.equal(draftConfiguration(draft(duplicate)),false);
});

test("PC28, PC31 and PC32 measure repeatable, linear and area charges with exact conversions", () => {
  const group = rule("PC28",{ min:1,max:3,inputUnit:"ft",rateUnit:"ft",rate:200 });
  const quote = quoteWith([group]);
  const rows = [{id:"one",length:"15",width:"12"},{id:"two",length:"12",width:"10"}];
  const key = groupPrefix + group.id;
  assert.equal(enquiryEstimate(quote,{[key]: JSON.stringify(rows)})?.totalCents,60000);
  assert.equal(enquiryEstimate(quote,{[key]: JSON.stringify([...rows,rows[0]])}),null);
  assert.equal(enquiryEstimate(quote,{[key]: "[]"}),null);
  assert.equal(enquiryEstimate(quote,{[key]: JSON.stringify(Array.from({length:4},(_,i) => ({ id:String(i),length:"1",width:"1" })))}),null);
  quote.pricingModel!.library!.rules.push(rule("PC32",{ field:"",price:5000 }));
  assert.equal(enquiryEstimate(quote,{[key]: JSON.stringify(rows)})?.totalCents,65000);
  const measure = quoteWith([rule("PC31",{length:"length",width:"width",inputUnit:"ft",rateUnit:"ft",rate:200})],
    [numeric("length",100),numeric("width",100)]);
  assert.equal(enquiryEstimate(measure,{length:"10",width:"12"})?.totalCents,24000);
  const linear = quoteWith([rule("PC31",{length:"length",width:"",inputUnit:"ft",rateUnit:"m",rate:10000}),
    rule("PC32",{field:"length",price:5000})],[numeric("length")]);
  assert.equal(enquiryEstimate(linear,{length:"1"})?.totalCents,8048);
  assert.equal(enquiryEstimate(linear,{length:"0"})?.totalCents,0);
});

test("PC29 and PC30 price named charges and independent guest categories", () => {
  const labour = quoteWith([rule("PC29",{ lines:[
    {id:"labour",name:"Labour",field:"hours",rate:5000},
    {id:"parts",name:"Materials",field:"quantity",rate:1500},
    {id:"tools",name:"Equipment",field:"",rate:7500},
  ] })],[numeric("hours",100),numeric("quantity",100)]);
  assert.equal(enquiryEstimate(labour,{ hours:"4",quantity:"10" })?.totalCents,42500);
  const meal = quoteWith([rule("PC30",{minimum:10,categories:[{id:"guests",name:"Guests",field:"people",rate:3000}]})],
    [numeric("people"),extra("addon",1000)]);
  assert.equal(enquiryEstimate(meal,{people:"100"})?.totalCents,300000);
  assert.equal(enquiryEstimate(meal,{people:"100",addon:true})?.totalCents,301000);
  assert.equal(enquiryEstimate(meal,{people:"9"}),null);
  assert.equal(enquiryEstimate(meal,{people:"9.5"}),null);
});

test("versions, private projections and pricing policies fail closed without changing verified drafts", () => {
  assert.equal(pricingCapabilities.length,32);
  assert.equal(capabilityRevision("PC21",1,2,"publish")?.fixture,"PC21-01");
  for (const id of ["PC33","PC40","unknown"]) assert.equal(capabilityRevision(id,1,2,"read"),undefined);
  assert.equal(capabilityRevision("PC21",2,2,"read"),undefined);
  assert.equal(capabilityRevision("PC21",1,1,"publish"),undefined);
  assert.equal(capabilityRevision("PC20",1,1,"read"),undefined);
  assert.ok(recommendedCapabilities("catering","cleaning").includes("PC30"));

  const q = quoteWith([rule("PC25",{sellingRate:13000})]);
  q.pricingModel!.library!.composition = { name: "Draft for internal sales" };
  assert.match(pricingRestriction(draft(q),existingPricingAccess) ?? "", /premium policy/);
  const access = configuredPricingAccess({ premium:true,allowCompositions:true,allowed:["PC25"],templates:["cleaning"] });
  assert.equal(pricingRestriction(draft(q),access,"cleaning"),null);
  assert.match(pricingRestriction(draft(q),access,"detail") ?? "", /template/);
  assert.match(pricingRestriction(draft({ ...q,industry:"detail" }),access,"cleaning") ?? "", /template/);
  const free = configuredPricingAccess({ premium:false,allowCompositions:false,allowed:["PC01"],templates:["cleaning"] });
  assert.match(pricingRestriction(draft(q),free,"cleaning") ?? "", /premium/);
  assert.equal(q.pricingModel!.library!.rules[0].enabled,true);
  delete q.pricingModel!.library!.composition;
  assert.match(pricingRestriction(draft(q),free,"cleaning") ?? "", /cost-plus markup/);
  q.pricingModel!.library!.rules[0].enabled = false;
  assert.equal(pricingRestriction(draft(q),free,"cleaning"),null);
  q.pricingModel!.tip = { fixed: [500], percentages: [], customMaximum: 0 };
  assert.match(pricingRestriction(draft(q),free,"cleaning") ?? "", /named tax/);
  assert.deepEqual(publicPricingLibrary(q.pricingModel!.library!),{version:1,rules:[]});
  assert.throws(() => configuredPricingAccess({premium:true,allowCompositions:true,allowed:["PC99"],templates:[]}));
  assert.equal(libraryConfiguration({version:1,rules:[{...q.pricingModel!.library!.rules[0],revision:99}]}),false);
});


test("a bounded repeatable pricing draft runs locally without unusual resource use", (t) => {
  const rules = [
    rule("PC28",{ id:"rooms",min:1,max:8,inputUnit:"ft",rateUnit:"m",rate:2500 }),
    rule("PC28",{ id:"stairs",min:1,max:8,inputUnit:"m",rateUnit:"ft",rate:1250 }),
    ...Array.from({length:10},(_,i) => rule("PC25",{id:"fee"+i,sellingRate:1500})),
  ];
  const q = quoteWith(rules);
  const rows = JSON.stringify(Array.from({length:8},(_,i) => ({ id:"item"+i,length:"20.125",width:"15.25" })));
  const answers = { [groupPrefix+"rooms"]:rows, [groupPrefix+"stairs"]:rows };
  let slowest = 0;
  for (let i = 0; i < 200; i++) {
    const start = performance.now();
    assert.ok(enquiryEstimate(q,answers)?.totalCents);
    slowest = Math.max(slowest,performance.now() - start);
  }
  t.diagnostic(`Slowest of 200 bounded library calculations: ${slowest.toFixed(2)} ms`);
  assert.ok(slowest < 200);
});
