import * as React from 'react';
import * as Primitive from '@radix-ui/react-accordion';
import '../../styles/cojeev/accordion.css';

// Cojeev's FAQ composition, adapted to Resolve's CSS and Radix height motion.
export type AccordionProps = React.ComponentProps<typeof Primitive.Root> & {
  appearance?: 'faq';
};

export function Accordion({ className, appearance = 'faq', ...props }: AccordionProps) {
  return <Primitive.Root data-slot="accordion" data-appearance={appearance} className={['v-acc', className].filter(Boolean).join(' ')} {...props} />;
}

export function AccordionItem({ className, ...props }: React.ComponentProps<typeof Primitive.Item>) {
  return <Primitive.Item data-slot="accordion-item" className={className} {...props} />;
}

export type AccordionTriggerProps = React.ComponentProps<typeof Primitive.Trigger> & {
  indicator?: React.ReactNode;
};

export function AccordionTrigger({ children, indicator, ...props }: AccordionTriggerProps) {
  return <Primitive.Header>
    <Primitive.Trigger data-slot="accordion-trigger" {...props}>
      {children}
      {indicator ?? <AccordionIndicator />}
    </Primitive.Trigger>
  </Primitive.Header>;
}

export function AccordionContent({ children, ...props }: React.ComponentProps<typeof Primitive.Content>) {
  return <Primitive.Content data-slot="accordion-content" {...props}>
    <div data-slot="accordion-content-inner">{children}</div>
  </Primitive.Content>;
}

export function AccordionIndicator(props: React.ComponentProps<'svg'>) {
  return <svg data-slot="accordion-indicator" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true" focusable="false" {...props}>
    <path d="M5 12h14" />
    <path data-icon-part="1" d="M12 5v14" />
  </svg>;
}
