type Chapter = readonly [title: string, ...paragraphs: string[]];

export type PublicPage = {
  label: string;
  title: string;
  intro: string;
  sections: Chapter[];
};

export const pages: Record<string, PublicPage> = {
  product: {
    label: "Product",
    title: "From material use to a better buying decision",
    intro:
      "Follow a material through ordering, receipt and chairside use. The same record tells you what arrived, where it went and who changed the balance.",
    sections: [
      [
        "Measure a month before changing orders",
        "Record use and waste separately, enter the cost of deliveries and count stock regularly. The materials baseline ranks recorded waste cost by item and shows the largest waste reason. Review that alongside usage and invoiced spend before reducing the next order.",
      ],

      [
        "Start with a stock count",
        "Set up your surgeries and stockrooms, then create or import the material catalogue. Give each material a stock unit, supplier pack size and reorder settings. A supplier can sell tips by the box while staff record them individually. Dentax uses the pack conversion you enter.",
        "Record opening balances against the actual room, batch and expiry. That first count gives the buying review a dependable starting point.",
      ],
      [
        "Move, wait or order",
        "Before raising an order, check what the room can use, which other rooms can spare stock and whether a delivery is due in time. Keep a draft when you plan to buy or defer it with a reason.",
        "Compare suppliers on the cost of meeting the shortage. Dentax shows pack rounding, surplus, discount, VAT and delivery using the figures you enter. A low item price can still lead to a bigger order.",
      ],
      [
        "Keep the order and the delivery separate",
        "Build a multi-line order, submit it for approval and export it for your supplier. Mark it sent after you send it through your usual channel. A purchase order updates the quantity on order. The receipt updates physical stock.",
        "Split a delivery across batches and record discrepancies alongside it. Keep the supplier PDF linked to the order or delivery so the invoice is available during review.",
      ],
      [
        "Close the loop at the chair",
        "Choose the surgery and the batch used. Record fractional quantities, keep waste separate and group materials in a saved procedure where appropriate. Moving stock between rooms changes both location balances without adding to the practice total.",
      ],
      [
        "Investigate a difference without rewriting history",
        "Count the shelf by room or category and review the difference before adjusting it. If stock moves during a count, Dentax flags the earlier balance. Linked reversals keep the original movement and the correction visible.",
      ],
      [
        "Review what is still on order",
        "An order for ten syringes can remain open after five arrive in one batch and three in another. Staff see eight in stock and two still due. The two received batches keep their own expiry dates so the surgery can choose the correct one.",
        "Check the movement history when stock is split between locations. A transfer does not count as a new purchase or as chairside consumption.",
      ],
      [
        "Go from a stock count to a buying decision",
        "Set minimum and target quantities in stock units. Dentax can compare the size of a shortage with eligible stock elsewhere and open orders. The practice decides which quantity to move or buy and which supplier pack to order.",
      ],
    ],
  },
  features: {
    label: "Features",
    title: "Track use, waste and spend by material",
    intro:
      "Owners review spend and control access. Managers receive, count and reorder stock. Clinicians record what they use at the chair.",
    sections: [
      [
        "Chairside use and waste",
        "Find stock in the selected surgery by name, reference or a supported barcode. Dentax suggests the earliest eligible batch. Choose the batch you actually used, enter the amount and add any waste separately with a reason.",
        "Expired and quarantined stock are blocked from normal use. Use undo for an eligible recent entry. For older errors, record a linked correction from the audit history.",
      ],
      [
        "Batches, transfers and recalls",
        "Check physical and usable balances by material, location and batch. Look up lot numbers and expiry dates, move stock between rooms and identify which locations still hold a recalled batch. Record quarantine, return or disposal against the affected stock.",
      ],
      [
        "Counts and purchasing approvals",
        "Enter physical counts against expected balances. Retain the count, explanation and approval. Owners can set a manager’s purchasing approval limit and grant nurses receiving or transfer access where needed.",
      ],
      [
        "Reports for the month-end review",
        "Review actual purchase expenditure, stock valuation, consumption, waste and supplier credits separately. Use filters and export to CSV, Excel or PDF. Inspect the source records behind a supplier comparison or estimated saving before using the figure in a decision.",
      ],
      [
        "Alerts and offline recording",
        "Review shortages, expiry and overdue deliveries in the workspace. Email alerts depend on the practice’s hosted configuration. On an authorised browser, eligible chairside entries can be queued during an interruption. Check the pending status and resolve any conflict after reconnecting.",
      ],
      [
        "Accounts and documents",
        "Use individual staff sign-ins. Owners and managers use an authenticator. Practice owners can suspend accounts, control location access and review the audit history. Supplier PDFs are available to authorised staff, and downloads are recorded.",
      ],
      [
        "Catalogue and pack sizes",
        "Give each material a category, internal reference, brand and stock unit. Use supplier references to distinguish similar products and set the pack size, purchase cost and VAT before you order.",
        "Use the import preview to catch missing fields or conflicting references before adding catalogue rows. Use separate opening balances to record the quantities already on the shelf.",
      ],
      [
        "Locations and permissions",
        "Give each physical room or store a location. Owners can restrict staff by role and location. Management actions, such as approval and supplier costs, depend on the access assigned to the account.",
      ],
    ],
  },
  compare: {
    label: "Compare",
    title: "What changes when you leave the stock spreadsheet",
    intro:
      "A spreadsheet works for a static catalogue or an occasional tally. Dentax is for practices that need the balance to follow every receipt, transfer and use.",
    sections: [
      [
        "When an order is late",
        "A spreadsheet needs someone to cross-check the shelf, the purchase order and the expected date. Dentax puts usable stock, spare stock elsewhere and the expected delivery in the same buying review.",
      ],
      [
        "When there is a recall",
        "A supplier order history tells you what you bought. A batch history helps you work out which surgery still has it, where it moved and which action the practice took.",
      ],
      [
        "When a count looks wrong",
        "A free-form tally can be edited after the fact. Dentax records the expected balance, what staff counted and what was approved. A correction is visible alongside the original movement.",
      ],
      [
        "When simpler tools are enough",
        "If one cupboard and a monthly item tally are all you need, a spreadsheet may be quicker to maintain. Dentax pays off when several people share stock, batches matter or repeat purchasing decisions depend on what the practice actually uses.",
        "Supplier orders still go through your normal channel. Dentax is standalone inventory software, with no supplier marketplace or clinical records integration.",
      ],
      [
        "When suppliers sell different pack sizes",
        "A unit-price column cannot show whether two quotes cover the same shortage unless the packs, discount and delivery are included. Compare how much usable stock each order provides, what the practice will pay and the number of spare units it will be left with.",
      ],
      [
        "What Dentax still needs from staff",
        "Dentax can only account for movements someone records. Enter receipts when goods arrive, log chairside use before the end of the session and count stock regularly. Use the sample to see whether those steps fit your team’s routine.",
      ],
    ],
  },
  about: {
    label: "About",
    title: "Built to help practices use more of what they buy",
    intro:
      "An invoice confirms what you were charged. The stockroom shows what arrived. A chairside record explains where it went. Dentax connects all three.",
    sections: [
      [
        "One practice, several stock locations",
        "Dentax is designed for UK dental practices with a central stockroom, multiple surgeries and smaller stores such as sterilisation cupboards. Each room has its own balance, and a manager can see the practice total.",
      ],
      [
        "Why we keep usage and waste separate",
        "A missing syringe could have been used, moved or discarded. Those are different decisions for a buyer. Keeping them separate helps the practice see whether to move stock, adjust an order or investigate waste.",
      ],
      [
        "What belongs in Dentax",
        "Use it for material inventory, suppliers, purchase orders, batch traceability and stock-related records. Keep clinical notes and patient identities in your clinical system. Use the practice’s established processes for medicines administration and controlled drugs.",
      ],
      [
        "What a practice manager can review",
        "Start the weekly review with shortages, pending deliveries and expiry rather than total stock alone. Look at where money is tied up, which lines were written off and what you can use from another room before ordering.",
      ],
      [
        "Start in one room",
        "Agree the stock units, choose a surgery and count one group of materials before widening setup. The sample workspace lets staff test that process without entering live information.",
      ],
    ],
  },
  pricing: {
    label: "Pricing",
    title: "A single workspace for each practice location",
    intro:
      "Staff and surgeries share the same practice workspace. The subscription is set per practice location.",
    sections: [
      [
        "What the workspace includes",
        "The same workspace includes inventory, purchasing approvals, batch and expiry tracking, chairside use, stock counts, reports and exports. Staff access is managed by role and location.",
      ],
      [
        "When registration opens",
        "The published plan is in GBP. Where a 14-day trial is offered, it can start without a payment card. Review the live price, applicable VAT and billing terms before starting a paid subscription.",
      ],
      [
        "Try your workflow first",
        "Open the sample practice and follow a short delivery, a transfer and a chairside entry. Sample records stay in your browser and are separate from any live practice.",
      ],
      [
        "How access works today",
        "The sample practice opens without a payment card. Existing users can sign in using the email their practice assigned. Public sign-up and hosted billing depend on the live plan shown above.",
      ],
      [
        "Check what the plan covers",
        "Review the quoted practice location, billing interval, applicable VAT and cancellation terms before paying. Supplier purchases are handled through your usual supplier account and are separate from the Dentax subscription.",
      ],
    ],
  },
  help: {
    label: "Help",
    title: "Find the next step when you get stuck",
    intro: "Use this guide for setup, everyday stock work and account access.",
    sections: [
      [
        "Start with one room",
        "Add a supplier and a surgery, set up a material with its stock and pack units, then enter the opening quantity for one batch. Confirm you can find it under Stock before importing the rest of the catalogue.",
      ],
      [
        "An order arrived short",
        "Open Receive stock and enter the quantity that arrived. Split batches where needed and record the discrepancy. Keep the order open if the supplier still owes stock.",
      ],
      [
        "A batch is unavailable",
        "Check the room, expiry, quarantine and usable balance. If the label is unclear, ask a manager to review it before recording use. When camera access is unavailable, search or enter the batch manually.",
      ],
      [
        "An entry is pending or incorrect",
        "Wait for confirmation after reconnecting. Review any conflict before recording a replacement. Use the undo option when available or ask a manager to review the original movement and record a correction.",
      ],
      [
        "Sign-in and recovery",
        "Use the email your practice owner assigned to you. Owners and managers should have their authenticator nearby. Use the recovery page with your saved code or ask the practice owner for help if you cannot access the account.",
      ],
      [
        "Prepare your first import",
        "Start with the material name, the unit used at the chair and the quantity per pack. Inspect the import preview. Use separate opening counts for batches that are already physically present.",
      ],
      [
        "Stock looks low but another room has some",
        "Open Buying review and check whether the stock in the other room is usable. If the transfer is appropriate, verify the batch and quantity, post the transfer and check the destination balance.",
      ],
    ],
  },
  security: {
    label: "Security",
    title: "Who can see and change practice records",
    intro:
      "Staff permissions determine which rooms, documents, financial data and stock actions are available.",
    sections: [
      [
        "Staff identity and session access",
        "Each person uses an individual account. Owners and managers use a time-based authenticator. Practice owners can suspend access, delegate specific actions and limit staff to the rooms they work in.",
      ],
      [
        "The record behind a stock change",
        "A posted movement records the actor, batch, location, time and quantity. Corrections retain a link to the original movement. The audit trail helps the practice investigate errors and reconcile stock counts.",
      ],
      [
        "Supplier documents",
        "Attach stock-related PDFs such as supplier invoices and delivery notes. Access is checked for the relevant practice, and document downloads are audited. Review attachments for patient information before uploading.",
      ],
      [
        "Devices, outages and incident reporting",
        "Authorise offline entry only on devices the practice controls. Protect devices against unauthorised access and suspend an affected account if credentials may have been lost. Raise suspected incidents through the support contact in your practice agreement.",
      ],
      [
        "Work on a shared device",
        "Keep individual access so that each recorded movement is attributed correctly. A manager should authorise offline entry only on a practice-managed browser and revoke access if a device is lost.",
      ],
      [
        "Recover an owner account",
        "Store the recovery code in the account owner’s password manager. Keep it separate from the device used for the authenticator. Follow the recovery screen if the password is lost, and save the replacement code after recovery.",
      ],
    ],
  },
  privacy: {
    label: "Privacy",
    title: "Privacy and practice data",
    intro:
      "This notice describes the information Dentax uses for inventory and account administration. Ask your practice for its staff privacy notice and hosted service agreement.",
    sections: [
      [
        "Information entered in Dentax",
        "Accounts record a staff name, email, role, assigned locations and security settings. Stock records can include a staff reference, timestamp, location, supplier, batch, quantities and the reason for a correction. Supplier documents may contain business contact details.",
      ],
      [
        "Why information is used",
        "Account information enables access, recovery and security controls. Staff references support stock accountability, purchasing and audit. Supplier contact details and documents support ordering and reconciliation. A practice should explain its lawful basis and staff monitoring in its own privacy information.",
      ],
      [
        "Practice and hosting responsibilities",
        "The practice decides why it collects staff and inventory information in its workspace. Where a hosted operator processes that data for the practice, the service agreement should identify the operator and providers, document instructions and set out security, retention and assistance with rights requests. Confirm those terms before uploading live data.",
      ],
      [
        "Service providers and location",
        "The hosted service needs application hosting and PostgreSQL storage. Where configured, transactional email sends invitations or alerts, and a billing provider handles checkout. The applicable provider list, any international transfers and safeguards should be set out in the practice’s hosted agreement.",
      ],
      [
        "Browser storage",
        "Dentax uses session cookies to keep staff signed in. The sample workspace and some preferences are stored in the browser. An authorised device can also hold pending offline entries until they are synchronised. Sign out on shared devices and check pending entries before clearing browser storage.",
      ],
      [
        "Retention and exports",
        "Posted stock movements remain in the audit history, including corrections. Account suspension ends access while maintaining the record of prior activity. Confirm retention periods, backups and arrangements for returning or deleting data with the practice and its operator. Exported reports are controlled by whoever downloads them.",
      ],
      [
        "Rights and enquiries",
        "Staff can contact the practice about access or correction of information and other rights that apply to their circumstances. For an unresolved concern in the UK, complaints can be made to the Information Commissioner’s Office. Keep patient names, treatment notes and other clinical information out of this workspace.",
      ],
      [
        "Opening the sample or a customer preview",
        "Sample stock changes live in browser storage for that preview. The King’s Street Dental sample and the general sample use separate local records. Do not type staff credentials, patient information or live supplier documents into either preview.",
      ],
    ],
  },
  terms: {
    label: "Terms",
    title: "Terms for using Dentax",
    intro:
      "These terms describe use of the website and sample practice. Live or paid access is subject to the terms agreed with the practice.",
    sections: [
      [
        "Who may use the workspace",
        "Use a live account only if the practice has authorised you. Keep passwords, recovery codes and authenticator access private. Practice owners are responsible for staff permissions and removing access when it is no longer needed.",
      ],
      [
        "What to record",
        "Use Dentax for lawful practice inventory operations. Enter accurate quantities and choose the location and batch actually involved. Leave patient identities and clinical records out of notes, uploads and exports.",
      ],
      [
        "Where the practice makes the decision",
        "Buying suggestions, expiry notices and valuations depend on the records entered. The practice decides whether to transfer, use, order or dispose of material, checks actual deliveries and follows applicable recall and clinical procedures.",
      ],
      [
        "The public sample",
        "Sample balances, staff and suppliers are illustrative. Changes are saved in the browser and may be lost when browser storage is cleared. Do not use the sample for practice data.",
      ],
      [
        "Paid access and support",
        "Where paid access is offered, review the quoted price, applicable taxes, renewal and cancellation terms before checkout. The practice agreement should identify the operator, support contact and any service commitments.",
      ],
      [
        "Suspension, exit and changes",
        "The practice can suspend staff accounts. Protect practice records by exporting what you need before closing a workspace. The applicable service agreement sets out access on termination, data return and retention, and notice of material changes.",
      ],
      [
        "Sample links and account access",
        "A shared sample link only opens fictional inventory. Live access requires a staff account from the practice. Use the invitation and recovery features only for the people and accounts they were issued to.",
      ],
    ],
  },
  accessibility: {
    label: "Accessibility",
    title: "Using Dentax with a keyboard, touch or zoom",
    intro:
      "Use the skip link to move to page content. On small screens, open Menu or Workspace menu to show navigation.",
    sections: [
      [
        "Working through a screen",
        "Visible focus shows where keyboard actions will apply. Wide reports scroll inside their own panels. Browser settings for reduced motion disable page transitions and moving indicators.",
      ],
      [
        "Tell us what got in the way",
        "Share the page, the action you took and the browser or assistive technology you used. Leave account and practice data out of the report.",
      ],
      [
        "Moving around the practice workspace",
        "Use Menu on a narrow screen and select a destination. Press Escape to dismiss an open navigation menu or dialog. Labels and focus outlines show the action as you move through the interface.",
      ],
    ],
  },
  changelog: {
    label: "Release notes",
    title: "Release notes",
    intro: "Dentax 1.0.0 is the first release.",
    sections: [
      [
        "Stock and purchasing",
        "Track materials by batch and location, compare supplier packs, approve orders and receive partial deliveries.",
      ],
      [
        "Practice operations",
        "Record chairside use and waste, run counts, trace recalls and export purchasing, stock and usage reports.",
      ],
      [
        "Practice preview",
        "The King’s Street Dental preview opens a sample owner workspace in the browser. The live workspace remains available through staff sign-in.",
      ],
    ],
  },
};
