// Manual highlighting fixture, not an application.
import { Component, input, signal } from '@angular/core'

@Component({
  selector: 'app-cart',
  host: {
    class: 'cart',
    '[class.empty]': 'items().length === 0',
    '(keydown.escape)': 'close()',
  },
  template: `
    @if (items().length > 0) {
      <ul>
        @for (item of items(); track item.id) {
          <li [class.sold]="item.sold" (click)="pick(item)">{{ item.label | titlecase }}</li>
        }
      </ul>
    } @else {
      <p>Your cart is empty.</p>
    }
  `,
  styles: `
    :host { display: block; }
    .cart {
      ul { margin: 0; }
      .sold { opacity: 0.5; }
    }
  `,
})
export class CartComponent {
  readonly title = input('Cart')
  readonly items = signal<{ id: number; label: string; sold: boolean }[]>([])

  // An ordinary object: `template` here is plain TypeScript, not Angular.
  readonly options = { template: '<b>not a template</b>' }

  pick(item: { id: number }): void {
    console.log(item.id)
  }

  close(): void {}
}
