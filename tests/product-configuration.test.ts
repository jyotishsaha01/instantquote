import assert from "node:assert/strict";
import { test } from "node:test";
import { approvedLimits, applyProductDiscount, discountScenarios, productActivationProblem, productPayload, releaseFeaturePlans, type ProductDiscount, type ProductRecord, type ProductTemplate } from "../src/domain/product-configuration.ts";
import { productCatalogue } from "../src/domain/product-catalogue.ts";
import { searchOfficialTemplates } from "../src/domain/template-search.ts";
import { quoteDraft } from "../src/domain/quote-draft.ts";
import { standardPricing } from "../src/domain/pricing-model.ts";
import { fromTemplateWithConditions } from "../src/domain/templates.ts";

const key = "TPL-FIXTURE-001";
const source = fromTemplateWithConditions("TPL-CLN-001");
const template: ProductTemplate = {
  industry:"fixture-service",name:"Textile restoration",description:"Quote restoration by garment.",business:"Test service",
  tier:"Free",aliases:["garment repair"],services:["mending"],related:["TPL-CLN-001"],theme:"",visualReview:true,
  configuration:quoteDraft({...source,industry:key,title:"Textile restoration estimate",pricingModel:standardPricing(),
    fields:[{id:"units",label:"Garments",required:true,rate:5000,options:[],kind:"quantity"}],
    pricing:{base:2000,minimum:0,surcharge:0,discount:0},conditions:undefined,design:{...source.design!,templateId:key}}, "USD"),
  fixtures:[{name:"Two garments",plan:"free",answers:{units:"2"},expected:{outcome:"exact",total:12000}}],
};
const industry: ProductRecord<"industry"> = { kind:"industry",key:template.industry,revision:2,version:1,active:true,
  draft:{name:"Textile services",description:"Garment repair",category:"Fabric care",defaults:"",essentials:["PC02"],recommendations:["PC10"]},snapshot:null };
industry.snapshot = industry.draft;
const release: ProductRecord = { kind:"template",key,revision:2,version:1,active:true,draft:template,snapshot:template };

test("F315 catalogue keeps official IDs and applies activated pricing, search and retirement", () => {
  const baseline = productCatalogue([]);
  assert.equal(baseline.cards.length,70);
  assert.equal(new Set(baseline.cards.map(({industryId}) => industryId)).size,35);
  const active = productCatalogue([industry,release]);
  assert.equal(active.cards.length,71);
  assert.equal(active.samples[key].fields[0].rate,5000);
  assert.equal(searchOfficialTemplates(active.cards,"garment repiar").related[0].id,key);
  assert.equal(searchOfficialTemplates(active.cards,"garment repair").matches[0].id,key);
  assert.equal(productCatalogue([industry,{...release,active:false}]).cards.length,70);
  assert.equal(productCatalogue([{...industry,active:false},release]).cards.length,70);
  assert.equal(productCatalogue([industry,{...release,active:null}]).cards.length,70);
});

test("F315 release validates independent pricing and rejects unsupported product settings", () => {
  assert.ok(productPayload("template",key,template));
  assert.equal(productActivationProblem("template",key,template,[industry],"sandbox"),null);
  assert.match(productActivationProblem("template",key,{...template,visualReview:false},[industry],"sandbox")!,/preview/);
  const bad = { ...template, fixtures:[{...template.fixtures[0],expected:{outcome:"exact" as const,total:100}}] };
  assert.match(productActivationProblem("template",key,bad,[industry],"sandbox")!,/failing pricing/);
  assert.equal(productPayload("template",key,{...template,script:"unsupported"}),null);
  assert.equal(productPayload("limits","free",{...approvedLimits.free,versions:-1}),null);
  assert.equal(productPayload("market","US",{...template, enabled:true}),null);
  assert.equal(productPayload("notification","quotation-email",{subject:"Quote",body:"Missing link"}),null);
});

test("F315 bulk discount uses supported threshold rules, and applying it twice leaves one charge", () => {
  const offer: ProductDiscount = {name:"Bulk discount",enabled:true,threshold:10,percentage:1000,plans:["free"],industries:[],
    expectedBelow:900,expectedAt:900,expectedAbove:990};
  assert.ok(discountScenarios("volume",offer).every(({passed}) => passed));
  assert.equal(productActivationProblem("feature","volume",offer,[],"sandbox"),null);
  assert.match(productActivationProblem("feature","volume",{...offer,expectedAt:901},[],"sandbox")!,/independent totals/);
  const quote = {...source,fields:template.configuration.fields};
  const once = applyProductDiscount(quote,"volume",offer,"units");
  assert.deepEqual(applyProductDiscount(once,"volume",offer,"units"),once);
  const usingOffer = {...template,configuration:quoteDraft(once,"USD")};
  assert.deepEqual(releaseFeaturePlans(usingOffer,[{kind:"feature",key:"volume",revision:1,version:1,
    active:true,draft:offer,snapshot:offer}]),["free"]);
});
