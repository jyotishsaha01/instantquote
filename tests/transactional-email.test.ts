import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { deliveryAddress, emailKinds, renderTransactionalEmail, type EmailKind } from "../src/domain/transactional-email.ts";
import { sesDeliveryEvent, snsCanonical, snsCertificateUrl, verifiedSnsEnvelope } from "../src/server/ses-feedback.ts";

test("EN02–09 · renders the entire matrix as branded HTML and text with safe unique actions", () => {
  const theme = { primary:"#806344",secondary:"#f4ece0",background:"#faf6ef",text:"#40352c",font:"serif",button:"pill",cta:"Request" } as const;
  for (const kind of Object.keys(emailKinds) as EmailKind[]) {
    const content = renderTransactionalEmail({ kind, theme, business:"Eleanor & Lucas", customer:"Alex <Morgan>", service:"Wedding photography",
      reference:"Q012", total:"$2,349.00 USD", version:1, wedding:true,date:"February 14, 2027", replyTo:"studio@example.test",
      url:"https://example.test/quotation#example" });
    assert.match(content.html, /#faf6ef/);
    assert.match(content.html, /#927450/);
    assert.match(content.html, /Alex &lt;Morgan&gt;/);
    assert.ok(!content.html.includes("Alex <Morgan>"));
    assert.equal((content.html.match(/<a href=/gu) ?? []).length,1);
    assert.match(content.text, /2,349[.]00 USD/);
    if (kind === "booking-customer") assert.match(content.text, /awaiting confirmation/);
    if (kind === "booking-confirmed") assert.match(content.text, /Confirmed date: February 14, 2027/);
  }
  const fallback = renderTransactionalEmail({kind:"enquiry-customer",theme,business:"Studio",customer:"Alex",reference:"Q1",service:"Event",
    url:"javascript:alert(1)",replyTo:"hello@example.test"});
  assert.match(fallback.html,/href="mailto:hello@example.test"/);
  assert.equal(deliveryAddress("Hello+Test@example.test"),"hello+test@example.test");
  assert.equal(deliveryAddress("person@example.test\r\nBcc: other@example.test"),undefined);
});

test("EN14–17 · checks the signed SNS envelope, bound topic and certificate URL before accepting feedback", async () => {
  const {privateKey,publicKey} = generateKeyPairSync("rsa",{modulusLength:2048});
  const topic = {arn:"arn:aws:sns:us-east-1:123456789012:instantquote-test",hostname:"sns.us-east-1.amazonaws.com"};
  const event = {eventType:"Bounce",bounce:{bounceType:"Permanent"},mail:{messageId:"provider-1",destination:["alex@example.test"],
    tags:{instantquote_job:["c5f3d1d1-6628-44dd-ad36-6109507e0e29"]}}};
  const message = {Type:"Notification",Message:JSON.stringify(event),MessageId:"event-1",Timestamp:new Date().toISOString(),TopicArn:topic.arn,
    SignatureVersion:"2",SigningCertURL:"https://sns.us-east-1.amazonaws.com/SimpleNotificationService-localfixture.pem",Signature:""};
  message.Signature = sign("RSA-SHA256",Buffer.from(snsCanonical(message)!),privateKey).toString("base64");
  const certificate = async () => publicKey;
  assert.equal(await verifiedSnsEnvelope(message,topic,certificate),true);
  assert.equal(await verifiedSnsEnvelope({...message,Message:"tampered"},topic,certificate),false);
  assert.equal(await verifiedSnsEnvelope({...message,TopicArn:topic.arn+"-other"},topic,certificate),false);
  assert.equal(await verifiedSnsEnvelope({...message,Timestamp:"2000-01-01T00:00:00Z"},topic,certificate),false);
  assert.equal(await verifiedSnsEnvelope({...message,SignatureVersion:"1"},topic,certificate),false);
  assert.equal(snsCertificateUrl("https://sns.us-east-1.amazonaws.com.evil.test/SimpleNotificationService-fixture.pem",topic.hostname),undefined);
  assert.deepEqual(sesDeliveryEvent(message.Message),{id:event.mail.tags.instantquote_job[0],address:"alex@example.test",receipt:"provider-1",status:"bounced",suppress:true});
  assert.equal(sesDeliveryEvent(JSON.stringify({...event,bounce:{bounceType:"Transient"}}))?.suppress,false);
  assert.equal(sesDeliveryEvent(JSON.stringify({...event,eventType:"Complaint"}))?.suppress,true);
});
