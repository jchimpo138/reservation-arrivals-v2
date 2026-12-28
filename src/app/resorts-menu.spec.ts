import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { ResortsMenu } from './resorts-menu';

@Component({ selector: 'app-stub-page', template: '' })
class StubPage {}

describe('ResortsMenu', () => {
  async function setup() {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'resorts/:resortId', component: StubPage }])],
    });
    const fixture = TestBed.createComponent(ResortsMenu);
    fixture.componentRef.setInput('resorts', [
      { id: 'beach', name: 'Beach Resort' },
      { id: 'city', name: 'City Resort' },
    ]);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    await fixture.whenStable();
    const button = el.querySelector('button')!;
    const isOpen = () => {
      const expanded = button.getAttribute('aria-expanded') === 'true';
      expect(el.querySelector('ul')!.hidden).toBe(!expanded);
      return expanded;
    };
    const open = async () => {
      button.click();
      await fixture.whenStable();
      expect(isOpen()).toBe(true);
    };
    return { fixture, el, button, isOpen, open };
  }

  it('lists the resorts and marks the one that is open', async () => {
    const { fixture, el, button, isOpen, open } = await setup();
    expect(isOpen()).toBe(false);
    await open();
    const links = [...el.querySelectorAll('a')];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Beach Resort', '/resorts/beach'],
      ['City Resort', '/resorts/city'],
    ]);

    links[1].click();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/resorts/city');
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([null, 'page']);
  });

  it('closes on Escape, on a click elsewhere and when keyboard focus moves on', async () => {
    const { fixture, el, button, isOpen, open } = await setup();
    const [first, last] = el.querySelectorAll('a');

    await open();
    first.focus();
    last.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(button);

    await open();
    document.body.click();
    await fixture.whenStable();
    expect(isOpen()).toBe(false);

    await open();
    last.focus();
    const next = document.body.appendChild(document.createElement('button'));
    next.focus();
    await fixture.whenStable();
    expect(isOpen()).toBe(false);
    next.remove();
  });
});
