import React from 'react';
import { createRoot } from 'react-dom/client';
import CommissionerClient from '../../app/commissioner/CommissionerClient';

const root = createRoot(document.getElementById('root'));
window.commissionerTest = {
  saves: [], navigation: [], refreshes: 0, clipboard: [], clipboardFails: false,
  saveResult: { ok: true, version: '2026-12-05T12:00:00.123457+00:00' },
  render(data) {
    root.render(<CommissionerClient data={data} weeks={[data.window]} viewer="member" />);
  }
};
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
  async write(items) {
    if (window.commissionerTest.clipboardFails) throw new Error('Test clipboard denial');
    const contents = {};
    for (const item of items) for (const type of item.types) contents[type] = await (await item.getType(type)).text();
    window.commissionerTest.clipboard.push(contents);
  }
} });
