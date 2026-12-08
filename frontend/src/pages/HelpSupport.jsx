import { Link } from 'react-router-dom';
import { IconArrowRight, IconCalendarEvent, IconMail, IconShieldCheck } from '@tabler/icons-react';

const FAQS = [
  {
    question: 'Who can create an account?',
    answer: <>Students need an IBA student email address and must verify it with the six-digit code sent to their inbox. Check your spam folder if it does not arrive, or use the resend option on the verification screen.</>
  },
  {
    question: 'How do I request a room?',
    answer: <>Open <Link to="/rooms">Rooms</Link>, choose a date and a free start time, then enter your group size and meeting purpose. Requests can be made up to 14 days ahead and last one to three hours.</>
  },
  {
    question: 'When is a room actually reserved?',
    answer: <>A submitted request is Pending until an admin reviews it. Pending requests do not hold the time. The room is reserved only after the request is Approved; you will receive a notification when its status changes.</>
  },
  {
    question: 'Why can’t I choose a time that looks open?',
    answer: <>Availability can change while you are choosing. Approved bookings and room closures block a time; pending requests do not. The app checks availability again when you submit and when an admin reviews the request.</>
  },
  {
    question: 'Can I cancel a booking?',
    answer: <>Students can cancel pending or approved bookings up to one hour before the start time. The booking status will change to Cancelled, and the time can become available to other students.</>
  },
  {
    question: 'How many people can attend?',
    answer: <>The attendee count must fit within the room’s listed capacity. Check the room details before requesting it so your group has enough seats.</>
  },
  {
    question: 'Where can I see updates?',
    answer: <>Your <Link to="/notifications">Notifications</Link> show booking decisions and reminders. Open <Link to="/bookings">My bookings</Link> to see the current status and history for each request.</>
  },
  {
    question: 'I need help with my account or a room facility.',
    answer: <>Use the six-digit email verification code to confirm access to your inbox. This app does not currently provide password reset or IBA single sign-on, and email verification does not confirm student enrollment. For a room or campus facilities issue, contact the relevant IBA office through its official support channels and include the room name, campus, and date.</>
  }
];

export default function HelpSupport() {
  return (
    <>
      <div className="page__head help-head">
        <p className="eyebrow">BREAKOUT ROOMS IBA</p>
        <h1>Help &amp; Support</h1>
        <p className="muted">Answers about accounts, room requests, approvals, and booking changes.</p>
      </div>

      <section className="help-quicklinks" aria-label="Helpful pages">
        <Link to="/rooms" className="help-quicklink"><span className="help-quicklink__icon"><IconCalendarEvent size={19} /></span><span><strong>Find a room</strong><small>Browse rooms and check availability</small></span><IconArrowRight className="help-quicklink__arrow" size={17} /></Link>
        <Link to="/bookings" className="help-quicklink"><span className="help-quicklink__icon"><IconShieldCheck size={19} /></span><span><strong>Check a request</strong><small>See status, decision, and booking history</small></span><IconArrowRight className="help-quicklink__arrow" size={17} /></Link>
      </section>

      <section className="help-faq" aria-labelledby="faq-heading">
        <div className="help-faq__head"><div><p className="eyebrow">QUICK ANSWERS</p><h2 id="faq-heading">Frequently asked questions</h2></div></div>
        {FAQS.map((faq, i) => <details className="help-faq__item" key={faq.question} open={i === 0}>
          <summary>{faq.question}<span aria-hidden="true" /></summary>
          <div className="help-faq__answer">{faq.answer}</div>
        </details>)}
      </section>

      <section className="help-contact" aria-labelledby="contact-heading">
        <div className="help-contact__icon"><IconMail size={20} /></div>
        <div><h2 id="contact-heading">Still need assistance?</h2><p className="muted">For support outside the booking workflow, contact the relevant IBA office through its official support channels. Share the room name, campus, and booking date so they can help faster.</p></div>
      </section>
    </>
  );
}
