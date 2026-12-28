import {chromium,webkit,devices} from 'playwright';
import {run} from './harness.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import jsQR from 'jsqr';

// Decode the exact bitmap a camera sees. Never send the address or the code to a service.
async function readQR(browser,desktop) {
  const png=await desktop.locator('.phone-qr').screenshot({animations:'disabled'});
  const canvas=await browser.newPage();
  try {
    const {bytes,width,height}=await canvas.evaluate(async base64=>{
      const img=new Image();
      img.src='data:image/png;base64,'+base64;
      await img.decode();
      const {width,height}=img;
      const c=document.createElement('canvas');
      c.width=width;c.height=height;
      const ctx=c.getContext('2d');
      ctx.drawImage(img,0,0);
      return {bytes:Array.from(ctx.getImageData(0,0,width,height).data),width,height};
    },png.toString('base64'));
    return jsQR(new Uint8ClampedArray(bytes),width,height)?.data;
  } finally {await canvas.close();}
}

await run(48932,async({base,post,root})=>{
  const folder=path.join(root,'mobile-demo');
  fs.mkdirSync(folder);
  const project=await (await post({action:'add',path:folder,name:'Mobile demo'})).json();
  const id=project.added;
  assert.ok(id);
  await post({action:'milestone',id,title:'Test the dashboard on a phone',effort:'small',status:'open',importance:'high',arr:true});
  await post({action:'goal',title:'Launch a mobile experience',projects:[id]});
  await post({action:'revenue',amount:48000,due:'2030-03-31',mrr:0,plans:[{projectId:id,name:'Mobile plan',price:150,count:500,checkpoint:100,billing:'month'}],
    base:{name:'Orchard',monthly:1500,currency:'CAD',rate:1.25,asOf:'2024-01-01'}});
  await post({action:'estimate',id,income:8600,hours:32,likelihood:70,rate:45,expenses:150,futureTokens:8,tokenRate:6,includeHistory:true});
  const desktopBrowser=await chromium.launch();
  const errors=[];
  const start=async (browser,opts)=>{
    const page=await browser.newPage(opts);
    page.setDefaultTimeout(5500);
    page.on('pageerror',error=>errors.push(error.message));
    return page;
  };
  const snap=async (page,name)=>{
    if (!process.env.SCREENSHOTS) return;
    fs.mkdirSync('test/output',{recursive:true});
    await page.screenshot({animations:'disabled',path:'test/output/'+name+'.png'});
  };
  const button=(page,action)=>page.locator('[data-action="'+action+'"]:visible').first();
  const fits=async (page,area)=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),area+' overflows');
  };
  try {
    const desktop=await start(desktopBrowser,{viewport:{width:1366,height:900}});
    await desktop.goto(base+'/#phone',{waitUntil:'networkidle'});
    await desktop.locator('.phone-admin[open]').waitFor();
    assert.equal((await (await fetch(base+'/api/phone')).json()).url,'');
    await desktop.keyboard.press('Escape');
    await button(desktop,'settings').click();
    await desktop.locator('dialog [data-action=phone]').click();
    await button(desktop,'phone-pair').click();
    await desktop.locator('.phone-code').waitFor();
    await desktop.keyboard.press('Escape');
    await desktop.waitForFunction(async()=>!(await (await fetch('/api/phone')).json()).pending);
    const engines=process.env.WEBKIT?[chromium,webkit]:[chromium];
    for (const engine of engines) {
      const browser=await engine.launch();
      const name=engine.name();
      try {
        await button(desktop,'phone').click();
        await snap(desktop,'phone-settings');
        await button(desktop,'phone-pair').click();
        const code=(await desktop.locator('.phone-code').textContent()).replace(' ','');
        const url=await readQR(desktopBrowser,desktop);
        assert.equal(url,'https://127.0.0.1:48934/');
        assert.equal(code.length,8);
        await snap(desktop,'phone-qr');
        const page=await start(browser,{...devices['iPhone 13'],ignoreHTTPSErrors:true,deviceScaleFactor:1});
        await page.goto(url,{waitUntil:'networkidle'});
        await snap(page,name+'-login');
        await page.fill('#code',code==='00000000'?'11111111':'00000000');
        await page.click('#login button');
        await page.locator('#error:not(:empty)').waitFor();
        await page.fill('#code',code.slice(0,4)+' '+code.slice(4));
        await page.click('#login button');
        await page.waitForSelector('html[data-phone] .metrics');
        await desktop.locator('[data-action=phone-revoke]').first().waitFor();
        await snap(desktop,'phone-paired');
        await snap(page,name+'-overview');
        assert.equal(await page.locator('[data-action=add],[data-action=phone],[data-action=connect],[data-action=paired]').count(),0);
        assert.match(await page.locator('.arr-panel').textContent(),/48,000/);
        for (const section of ['overview','priorities','projects','sessions','analysis','value','activity','starred']) {
          if (['analysis','value','activity','starred'].includes(section)) {
            await page.click('#phone-nav [data-action=toggle-sidebar]');
            await page.locator('#sidebar [data-action=nav][data-value='+section+']').click();
          } else await page.click('#phone-nav [data-value='+section+']');
          await page.locator('h1').waitFor();
          assert.equal(await page.locator('[data-action=step],[data-action=step-check],[data-action=goal],[data-action=revenue],[data-action=estimate],[data-action=more]').count(),0);
          for (const width of [320,375,430,768,390]) {
            await page.setViewportSize({width,height:844});
            await fits(page,name+' '+section+' at '+width);
          }
          if (['priorities','value','sessions','analysis'].includes(section)) await snap(page,name+'-'+section);
          if (section==='priorities') {
            await page.click('.scenario-fold summary');
            await page.reload({waitUntil:'networkidle'});
            assert.equal(await page.locator('h1').innerText(),'Priorities');
            assert.equal(await page.locator('.scenario-fold').evaluate(e=>e.open),true);
            await page.locator('.plan-panel [data-action=details][data-value="'+id+'"]').first().click();
            await page.waitForSelector('dialog.drawer');
            assert.equal(await page.locator('dialog [data-action=edit],dialog [data-action=star],dialog [data-action=hide],dialog a[href^="http://localhost"]').count(),0);
            await snap(page,name+'-project');
            await button(page,'close').click();
          }
        }
        await page.click('#phone-nav [data-value=projects]');
        await page.fill('#search','Mobile demo');
        await page.locator('.project-name button').first().waitFor();
        await button(page,'clear-search').click();
        // An unreachable host must hide projects until the browser authenticates again.
        await page.context().setOffline(true);
        await button(page,'refresh').click();
        await page.getByText('Connection paused',{exact:true}).waitFor();
        assert.equal(await page.locator('#shell').count(),0);
        await page.context().setOffline(false);
        if (await page.locator('[data-action=reconnect]').count()) await page.evaluate(()=>window.dispatchEvent(new Event('online'))).catch(()=>{});
        await page.waitForSelector('#phone-nav');
        assert.equal(await page.locator('h1').innerText(),'All projects');
        await button(page,'filter-menu').click();
        await page.selectOption('#filters select[name=status]','Running');
        await page.click('#filters .primary');
        await page.click('#phone-nav [data-action=toggle-sidebar]');
        await button(page,'settings').click();
        await page.locator('[data-action=appearance][data-value=light]').click();
        assert.ok(await page.locator('html[data-theme=light]').count());
        await snap(page,name+'-settings');
        // Revoke a second browser while it is looking at a dialog, leaving the first online.
        await button(desktop,'phone-pair').click();
        const another=await start(browser,{...devices['Pixel 7'],ignoreHTTPSErrors:true,deviceScaleFactor:1});
        await another.goto(url,{waitUntil:'networkidle'});
        await another.fill('#code',(await desktop.locator('.phone-code').textContent()).replace(' ',''));
        await another.click('#login button');
        await another.waitForSelector('#phone-nav');
        await another.click('#phone-nav [data-action=toggle-sidebar]');
        await button(another,'settings').click();
        await another.locator('[data-action=logout]').waitFor();
        await desktop.locator('[data-action=phone-revoke]').nth(1).click();
        await button(desktop,'phone-confirm').click();
        await desktop.locator('[data-action=phone-revoke]').first().waitFor();
        await another.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
        await another.getByText('Pair your phone again',{exact:true}).waitFor();
        assert.equal(await another.locator('#shell,dialog').count(),0);
        await another.close();
        await button(page,'logout').click();
        await page.getByText('Signed out',{exact:true}).waitFor();
        assert.equal(await page.locator('#shell').count(),0);
        const info=await (await fetch(base+'/api/phone')).json();
        assert.equal(info.sessions.length,0);
        await desktop.keyboard.press('Escape');
        console.log(name+' passed phone pairing, QR decoding, eight views, navigation, offline recovery, refresh, revocation and logout');
      } finally {await browser.close();}
    }
    assert.deepEqual(errors,[]);
  } finally {await desktopBrowser.close();}
});
