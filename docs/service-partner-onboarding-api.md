# Profile, Address, and Service Partner API

Base URL: `http://localhost:3001/api` (or the port configured by `PORT`)

All endpoints below require `Authorization: Bearer <authToken>`. The user ID
comes from the token. Never send `userId`. GET identifiers use query
parameters; PUT and POST identifiers use JSON bodies.

## Service-partner personal profile

```http
GET /service-partners/personal-details
PUT /service-partners/personal-details
```

```json
{
  "profilePicUrl": "https://storage.example.com/profile.jpg",
  "firstName": "Ayush",
  "lastName": "Bansal",
  "email": "ayush@example.com",
  "alternativeMobile": "9876543210"
}
```

## Service catalog

```http
GET /services
GET /service?serviceId=1
```

## View, edit, and delete an offered service

`GET /service-partners/services` returns only globally active catalogue items.
For an existing partner, a service or sub-service with `isEnabled: false` stays
in the response only when that partner had already selected it, allowing the
partner to view or delete the old configuration. Its `isEnabled` value tells
the app that it cannot be newly selected. `vehicleModels` is always an array;
it is `[]` when no vehicle brand/model support has been saved (never `{}`).

Each service also contains `serviceOptions`, limited to globally active and
enabled options.

```http
GET /service-partners/services/details?serviceCenterId=10&serviceId=6
DELETE /service-partners/services
```

The GET returns one selected service, including its selected Walk In/Home/
PickNDrop modes, vehicle support, and available service options. Delete body:

```json
{
  "serviceCenterId": 10,
  "serviceId": 6
}
```

Deleting a service also deletes its dependent sub-service, vehicle-support,
model, and pricing configuration records.

### Global catalogue disable flags

`service_types`, `service_sub_types`, and `service_options` each now have:

```sql
is_enabled BOOLEAN NOT NULL DEFAULT TRUE
is_globally_enabled BOOLEAN NOT NULL DEFAULT TRUE
```

Use `is_enabled = false` to stop new selection while retaining an old partner's
configuration for viewing/deletion. Use `is_globally_enabled = false` to hide
the item for every old and new partner, even if it was selected earlier.

## Service-partner onboarding

```http
GET /service-partners/onboarding
```

Returns the three completion flags and `isProfileUpdated`.

## Single-centre service-partner compatibility API

These endpoints match the original service-app contract. The authenticated
partner's first active service centre is used automatically, so the client does
not send `serviceCenterId`.

```http
GET /service-partners/service-centre-address
PUT /service-partners/service-centre-address
GET /service-partners/services
PUT /service-partners/services
```

`PUT /service-partners/services` saves offered services along with delivery types (`subServices` or `subServiceIds`), travel distance radius for service delivery, supported vehicle types (`vehicleTypes`: `BIKE`, `CAR`), and tyre types for puncture (`tyreTypes`: `TUBELESS`, `TUBE`). Existing services are preserved without deletion.

### Delivery Modes & Travel Distances:
- **`HOME_SERVICE`**: Configure the maximum distance (in km) the service technician can travel from the service centre (e.g. `10` km).
- **`PICK_N_DROP`**: Configure the maximum distance (in km) the service centre can travel to pick up & drop off vehicles (e.g. `15` km). Distances for Home Service and Pick & Drop can be the same or different.
- **`WALK_IN`**: Distance is **not applicable** (always `null`) since the customer brings the vehicle to the service centre.

#### Option 1: Using `subServices` array of objects (Recommended):
```json
{
  "serviceId": 2,
  "subServices": [
    { "subServiceId": 4 },
    { "subServiceId": 5, "distanceKm": 15 },
    { "subServiceId": 6, "distanceKm": 10 }
  ],
  "vehicleTypes": ["BIKE"]
}
```
*(Also supports `subServiceCode`: `"WALK_IN"`, `"PICK_N_DROP"`, `"HOME_SERVICE"`)*

#### Option 2: Using `subServiceIds` + explicit distance fields:
```json
{
  "serviceId": 2,
  "subServiceIds": [4, 5, 6],
  "homeServiceDistanceKm": 10,
  "pickNDropDistanceKm": 15,
  "vehicleTypes": ["BIKE"]
}
```

#### Batch service configuration:
```json
{
  "services": [
    {
      "serviceId": 2,
      "subServices": [
        { "subServiceId": 4 },
        { "subServiceId": 5, "distanceKm": 15 },
        { "subServiceId": 6, "distanceKm": 10 }
      ],
      "vehicleTypes": ["BIKE"]
    }
  ]
}
```

## Partner service pricing

```http
GET /service-partners/pricing/catalog?serviceId=2&vehicleCategory=BIKE
GET /service-partners/pricing?serviceId=2
PUT /service-partners/pricing
```

`serviceCenterId` is optional; if omitted, the partner's primary active centre is auto-resolved. `vehicleCategory` is optional in the GET APIs (defaults to `BIKE` for Bike Service, `CAR` for Car Service, or returns all categories).

### Pricing Catalog (`GET /service-partners/pricing/catalog`)
- For **Bike/Car Service**: Returns active delivery modes (`Walk In`, `PickNDrop`, `Home Service`), service options (`General Service`, `Engine Oil Service`), supported brands (e.g., Bajaj, Hero), all models under each brand, and any existing price configurations.
- For **Puncture**: Returns active delivery modes, supported vehicle categories, tyre types (`TUBELESS`, `WITH_TUBE`), and existing pricing for each tyre type.

### Bike/Car Service Pricing Update (`PUT /service-partners/pricing`)
Matches the Walk In Service and Model Pricing UI:
1. `defaultPrice`: Base price applying to all models of the selected `brandIds`.
2. `brandIds`: Array of company IDs selected under "Apply to Brands" (e.g. `[4, 1]` for Bajaj & Hero).
3. `models`: Array of specific model overrides set in "View Model Pricing" (e.g., Platina at ₹150 while default is ₹200). Models without overrides automatically inherit `defaultPrice`.
4. `pickNDropCharge`: Additional charge for Pick & Drop service (if enabled).
5. `homeServiceCharge`: Additional charge for Home service (if enabled).

```json
{
  "serviceId": 2,
  "serviceOptionId": 10,
  "vehicleCategory": "BIKE",
  "defaultPrice": 200,
  "pickNDropCharge": 100,
  "homeServiceCharge": 150,
  "brandIds": [4, 1],
  "models": [
    { "modelId": 21, "overridePrice": 150 }
  ]
}
```

### Puncture Pricing Update (`PUT /service-partners/pricing`)
Configure pricing for Tubeless Tyre and Tube Tyre (Walk In base price, plus Pick & Drop and Home Service charges).

Single tyre type:
```json
{
  "serviceId": 6,
  "vehicleCategory": "BIKE",
  "tyreType": "TUBELESS",
  "defaultPrice": 100,
  "pickNDropCharge": 50,
  "homeServiceCharge": 100
}
```

Or batch save both tyre types:
```json
{
  "serviceId": 6,
  "vehicleCategory": "BIKE",
  "pricing": [
    {
      "tyreType": "TUBELESS",
      "defaultPrice": 100,
      "pickNDropCharge": 50,
      "homeServiceCharge": 100
    },
    {
      "tyreType": "WITH_TUBE",
      "defaultPrice": 80,
      "pickNDropCharge": 50,
      "homeServiceCharge": 100
    }
  ]
}
```
### Running Repair Pricing Update (`PUT /service-partners/pricing`)
Configure pricing for Running Repair (`serviceId: 5`). No `serviceOptionId` is needed:
```json
{
  "serviceId": 5,
  "vehicleCategory": "BIKE",
  "defaultPrice": 150,
  "pickNDropCharge": 50,
  "homeServiceCharge": 50,
  "brandIds": [4, 1],
  "models": [
    { "modelId": 21, "overridePrice": 180 }
  ]
}
```

> **Pricing Isolation Rule:**
> Puncture and Running Repair are top-level primary services. They must **never** be configured or priced under Bike Service or Car Service. If a partner offers Puncture or Running Repair, they enable them in `PUT /service-partners/services` and configure their prices directly under `serviceId: 6` (Puncture) and `serviceId: 5` (Running Repair).

## Service configuration (Walk In, Home Service, PickNDrop)

This is intentionally separate from pricing. First select the top-level Bike
Service using `PUT /service-partners/services`; then use these APIs to configure
which delivery sub-services that selected service provides.

```http
GET /service-partners/service-configuration?serviceCenterId=10&serviceId=2
PUT /service-partners/service-configuration
```

Bike Service with all three sub-services:

```json
{
  "serviceCenterId": 10,
  "serviceId": 2,
  "subServiceIds": [4, 5, 6]
}
```

Get the IDs from the GET response. `PUT` replaces the selected list for that
one service. Every service can select Walk In, PickNDrop, and Home Service.

## Vehicle brand and puncture support

Partners can view all vehicle companies, including flags indicating whether the partner provides service for that company and each of its models. Pass optional `serviceId` to check support for a specific service (or omit to check across all services):

```http
GET /service-partners/vehicle-companies?vehicleCategory=BIKE
GET /service-partners/vehicle-companies?vehicleCategory=BIKE&serviceId=2
GET /service-partners/vehicle-companies?vehicleCategory=CAR&serviceId=1
GET /service-partners/service-vehicle-support?serviceId=2
PUT /service-partners/service-vehicle-support
```

The company-catalog response returns only the list of companies along with `isSupported` / `isSelected` / `isProvided` flags:

```json
{
  "status": 200,
  "message": "Vehicle companies fetched successfully",
  "data": [
    {
      "companyId": 4,
      "companyName": "Bajaj",
      "isSupported": true,
      "isSelected": true,
      "isProvided": true
    },
    {
      "companyId": 1,
      "companyName": "Hero",
      "companyShortName": "HERO",
      "logoUrl": "https://upload.wikimedia.org/wikipedia/commons/thumb/0/00/Hero_MotoCorp_Logo.svg/500px-Hero_MotoCorp_Logo.svg.png",
      "isSupported": true,
      "isSelected": true,
      "isProvided": true
    },
    {
      "companyId": 2,
      "companyName": "Honda",
      "companyShortName": "HONDA",
      "logoUrl": "https://upload.wikimedia.org/wikipedia/commons/thumb/7/7b/Honda_Logo.svg/500px-Honda_Logo.svg.png",
      "isSupported": false,
      "isSelected": false,
      "isProvided": false
    }
  ]
}
```

Bike Service with selected companies (`companyIds`):
> Selecting a company automatically enrolls all models under that company.

```json
{
  "serviceId": 2,
  "vehicleSupports": [{
    "vehicleCategory": "BIKE",
    "companyIds": [4, 1],
    "tyreTypes": []
  }]
}
```

For Car Service, use `vehicleCategory: "CAR"` and car-company IDs from the
Car catalog. For Running Repair, send one or both support entries; each entry
must have the companies serviced:

```json
{
  "serviceCenterId": 10,
  "serviceId": 5,
  "vehicleSupports": [
    { "vehicleCategory": "BIKE", "companyIds": [4, 1], "tyreTypes": [] },
    { "vehicleCategory": "CAR", "companyIds": [2, 3], "tyreTypes": [] }
  ]
}
```

Puncture supports Bike, Car, or both. Companies are not required; instead send
the tyre construction types supported for each selected vehicle category:

```json
{
  "serviceCenterId": 10,
  "serviceId": 6,
  "vehicleSupports": [
    {
      "vehicleCategory": "BIKE",
      "companyIds": [],
      "tyreTypes": ["TUBELESS", "WITH_TUBE"]
    },
    {
      "vehicleCategory": "CAR",
      "companyIds": [],
      "tyreTypes": ["TUBELESS"]
    }
  ]
}
```

The support GET response returns the selected categories, tyre types, and the
selected companies. Sending PUT again replaces all support details for that
service.

The centre-address PUT accepts the service-centre body shown below. It creates
the centre on the first call and updates it on later calls. The services PUT
body is:

```json
{
  "serviceIds": [1, 3]
}
```

Personal details are shared profile data. Service-centre details and service
selection require a `service_partner` account.

## Service centres

```http
GET /service-partners/service-centres
GET /service-partners/service-centre?serviceCenterId=10
POST /service-partners/service-centres
PUT /service-partners/service-centres
```

POST body:

```json
{
  "serviceCenterName": "MyYaan Service Centre",
  "serviceCenterPicUrl": "https://storage.example.com/centre.jpg",
  "addressLine1": "123 Main Road",
  "addressLine2": "Near City Mall",
  "city": "Delhi",
  "state": "Delhi",
  "pincode": "110001",
  "latitude": 28.6139,
  "longitude": 77.209
}
```

POST returns `serviceCenterId`. PUT uses the same fields plus
`"serviceCenterId": 10` in the body.

## Services offered by a centre

```http
GET /service-partners/service-centres/services?serviceCenterId=10
PUT /service-partners/service-centres/services
```

```json
{
  "serviceCenterId": 10,
  "serviceIds": [1, 3]
}
```

PUT replaces the centre's previous service selection.

## Partner Home Screen Services

Returns only those services that have been added by the service partner for their active service centre. Unadded catalog services are excluded.

```http
GET /service-partners/home/services
GET /service-partners/home/services?serviceId=2
```

Optional Query Parameters:
- `serviceCenterId` (number, optional): If omitted, the partner's primary active centre is auto-resolved.
- `serviceId` (number, optional): If provided, returns the details object for that specific added service (returns `404` if not added).

Response (`GET /service-partners/home/services`):
```json
{
  "status": 200,
  "message": "Home service list fetched successfully",
  "data": [
    {
      "serviceCenterId": 4,
      "serviceId": 2,
      "serviceCode": "BIKE_SERVICE",
      "serviceName": "Bike Service",
      "serviceType": "service",
      "status": "Active",
      "submittedAt": "2026-09-23T03:59:48.432Z",
      "submittedOn": "23 Sep 2026, 09:29 AM",
      "serviceTypeSummary": "Home Service, PickNDrop, Walk In Service",
      "vehicleTypeSummary": "Bike",
      "tyreTypeSummary": "",
      "subServices": [
        {
          "subServiceId": 4,
          "subServiceCode": "WALK_IN",
          "subServiceName": "Walk In Service"
        },
        {
          "subServiceId": 5,
          "subServiceCode": "PICK_N_DROP",
          "subServiceName": "PickNDrop"
        },
        {
          "subServiceId": 6,
          "subServiceCode": "HOME_SERVICE",
          "subServiceName": "Home Service"
        }
      ],
      "vehicleTypes": [
        "BIKE"
      ],
      "tyreTypes": []
    }
  ]
}
```

## Service Centre Operational Hours & Slot Capacities

Service centres can set their opening and closing hours or choose the **24x7** option.
Slots are automatically generated in **2-hour intervals** across the operational window.
For each 2-hour slot, the service centre can configure capacities for Walk In, Pick & Drop, and Home Service (or use system defaults).

### Defaults:
- `walkInCapacity`: **5**
- `pickNDropCapacity`: **2**
- `homeServiceCapacity`: **2**
- `slotDurationHours`: **2** (always 2-hour intervals)

```http
GET /service-partners/timing-slots
PUT /service-partners/timing-slots
POST /service-partners/timing-slots
```

Optional Query Param:
- `serviceCenterId` (number, optional): If omitted, the authenticated partner's primary active centre is auto-resolved.

### 1. Fetch Timings & Slots (`GET /service-partners/timing-slots`)
Returns current operational configuration, default capacities, and all generated 2-hour slots:
```json
{
  "status": 200,
  "message": "Service centre timing and slots fetched successfully",
  "data": {
    "serviceCenterId": 4,
    "isConfigured": true,
    "isOpen24x7": false,
    "openingTime": "08:00",
    "closingTime": "20:00",
    "openDays": [
      "MONDAY",
      "TUESDAY",
      "WEDNESDAY",
      "THURSDAY",
      "FRIDAY",
      "SATURDAY"
    ],
    "slotDurationHours": 2,
    "defaultWalkInCapacity": 5,
    "defaultPickNDropCapacity": 2,
    "defaultHomeServiceCapacity": 2,
    "slots": [
      {
        "slotId": "08:00-10:00",
        "startTime": "08:00",
        "endTime": "10:00",
        "walkInCapacity": 8,
        "pickNDropCapacity": 3,
        "homeServiceCapacity": 3,
        "totalCapacity": 14,
        "isAvailable": true,
        "isCustomized": true
      },
      {
        "slotId": "10:00-12:00",
        "startTime": "10:00",
        "endTime": "12:00",
        "walkInCapacity": 5,
        "pickNDropCapacity": 2,
        "homeServiceCapacity": 2,
        "totalCapacity": 9,
        "isAvailable": true,
        "isCustomized": false
      },
      {
        "slotId": "12:00-14:00",
        "startTime": "12:00",
        "endTime": "14:00",
        "walkInCapacity": 4,
        "pickNDropCapacity": 1,
        "homeServiceCapacity": 1,
        "totalCapacity": 6,
        "isAvailable": false,
        "isCustomized": true
      }
    ]
  }
}
```

### 2. Configure Regular Hours & Custom Slots (`PUT /service-partners/timing-slots`)
Opening and closing times must span 2-hour multiples. Custom slots allow overriding capacity or availability on specific 2-hour slots:
```json
{
  "serviceCenterId": 4,
  "isOpen24x7": false,
  "openingTime": "08:00",
  "closingTime": "20:00",
  "openDays": [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY"
  ],
  "defaultWalkInCapacity": 5,
  "defaultPickNDropCapacity": 2,
  "defaultHomeServiceCapacity": 2,
  "slots": [
    {
      "startTime": "08:00",
      "endTime": "10:00",
      "walkInCapacity": 8,
      "pickNDropCapacity": 3,
      "homeServiceCapacity": 3,
      "isAvailable": true
    },
    {
      "startTime": "12:00",
      "endTime": "14:00",
      "walkInCapacity": 4,
      "pickNDropCapacity": 1,
      "homeServiceCapacity": 1,
      "isAvailable": false
    }
  ]
}
```

### 3. Configure 24x7 Mode (`PUT /service-partners/timing-slots`)
When `isOpen24x7` is `true`, all 12 two-hour slots (from `00:00-02:00` up to `22:00-24:00`) are automatically activated:
```json
{
  "serviceCenterId": 4,
  "isOpen24x7": true,
  "defaultWalkInCapacity": 5,
  "defaultPickNDropCapacity": 2,
  "defaultHomeServiceCapacity": 2
}
```



## Service Partner Bank Details

Bank details can only be posted once per service partner / service centre. Once registered, edits are strictly disabled to ensure payment security.

```http
GET /api/service-partners/bank-details
POST /api/service-partners/bank-details
```

### 1. Fetch Bank Details (`GET /api/service-partners/bank-details`)
Returns the registered bank account (with masked account number) or `isBankDetailsAdded: false`.

Response:
```json
{
  "status": 200,
  "message": "Bank details fetched successfully",
  "data": {
    "isBankDetailsAdded": true,
    "bankDetails": {
      "bankDetailId": "1",
      "serviceCenterId": "4",
      "userId": 17,
      "accountHolderName": "Ayush Bansal",
      "accountNumber": "123456789012",
      "bankName": "HDFC Bank",
      "ifscCode": "HDFC0001234",
      "isVerified": false,
      "maskedAccountNumber": "********9012",
      "createdAt": "2026-10-07T04:41:18.000Z"
    }
  }
}
```

### 2. Save Bank Details (`POST /api/service-partners/bank-details`)
Request Body:
```json
{
  "accountHolderName": "Ayush Bansal",
  "accountNumber": "123456789012",
  "confirmAccountNumber": "123456789012",
  "bankName": "HDFC Bank",
  "ifscCode": "HDFC0001234"
}
```
*Note: If bank details have already been submitted, this endpoint returns `400 Bad Request` with message: `"Bank details are already registered and cannot be edited. Please contact support for any modifications."`*

---

## Service Bookings & Partner Execution Flow

### 1. Home Screen Bookings Overview (`GET /api/service-partners/home/bookings`)
Returns **only** the last completed/past booking and the nearest upcoming/in-progress booking.

```http
GET /api/service-partners/home/bookings
GET /api/service-partners/bookings/overview
```

Response:
```json
{
  "status": 200,
  "message": "Home booking overview fetched successfully",
  "data": {
    "lastBooking": {
      "bookingId": 5,
      "bookingNumber": "BK20261006RVAVLT",
      "bookingDate": "2026-10-06",
      "bookingTimeSlot": "11:00 AM - 01:00 PM",
      "slotStartTime": "11:00:00",
      "slotEndTime": "13:00:00",
      "bookingStatus": "COMPLETED",
      "paymentStatus": "PAID",
      "paymentMode": "PAY_NOW",
      "customer": {
        "userId": 13,
        "name": "Ayush Bansal",
        "mobile": "9045180120",
        "profilePicUrl": "https://storage.example.com/profile.jpg"
      },
      "vehicle": {
        "vehicleType": "BIKE",
        "vehicleNumber": "DL01AB1234",
        "companyName": "Bajaj",
        "companyLogoUrl": "https://upload.wikimedia.org/.../Bajaj_Auto_Logo.svg.png",
        "modelName": "Avenger Street 160",
        "modelImageUrl": "https://assets.myyaan.com/catalog/bikes/bajaj_avenger_street_160.png"
      },
      "service": {
        "serviceId": 2,
        "serviceName": "Bike Service",
        "serviceCode": "BIKE_SERVICE",
        "subService": {
          "subServiceId": 4,
          "subServiceCode": "WALK_IN",
          "subServiceName": "Walk In Service"
        },
        "serviceOption": {
          "serviceOptionId": 10,
          "serviceOptionName": "General Service"
        }
      },
      "pricing": {
        "basePrice": 500,
        "deliveryCharge": 0,
        "discountAmount": 50,
        "commissionAmount": 50,
        "extraAmount": 0,
        "extraAmountReason": null,
        "totalAmount": 500,
        "paidAmount": 500,
        "dueAmount": 0
      },
      "timing": {
        "serviceStartedAt": "2026-10-06T06:00:00.000Z",
        "serviceCompletedAt": "2026-10-06T07:30:00.000Z",
        "createdAt": "2026-10-06T05:00:00.000Z"
      }
    },
    "latestUpcomingBooking": {
      "bookingId": 6,
      "bookingNumber": "BK2026100721OC42",
      "bookingDate": "2026-10-07",
      "bookingTimeSlot": "11:00 AM - 01:00 PM",
      "bookingStatus": "CONFIRMED",
      "paymentStatus": "PAID",
      "customer": { ... },
      "vehicle": { ... },
      "service": { ... },
      "pricing": { ... }
    }
  }
}
```

### 2. View All Previous Bookings (`GET /api/service-partners/bookings/previous`)
Lists all previous bookings (COMPLETED, CANCELLED, or past dates). Supports pagination (`?page=1&limit=20`).

### 3. View All Upcoming Bookings (`GET /api/service-partners/bookings/upcoming`)
Lists all upcoming bookings (CONFIRMED, IN_PROGRESS, PENDING with future dates). Supports pagination (`?page=1&limit=20`).

### 4. Booking Details (`GET /api/service-partners/bookings/:bookingId`)
Returns complete details including customer profile, vehicle information, delivery mode (Walk In / Pick & Drop / Home Service), pricing breakdown, and payment transaction history.

### 5. Start Service (`POST /api/service-partners/bookings/:bookingId/start`)
Partner initiates service when the vehicle arrives. Sets `bookingStatus: "IN_PROGRESS"` and records `serviceStartedAt`.

### 6. Finish Service with Extra Amount (`POST /api/service-partners/bookings/:bookingId/finish`)
Partner marks the service as finished and can add extra amounts (e.g. for replacement parts or additional repair).

Request Body:
```json
{
  "extraAmount": 200,
  "extraAmountReason": "Brake wire replacement & clutch tuning",
  "isCashCollected": false,
  "paymentMode": "ONLINE"
}
```

Calculations & Behavior:
- `totalAmount = basePrice + deliveryCharge + extraAmount - discountAmount`
- `dueAmount = totalAmount - paidAmount`
- If `isCashCollected: true` or `paymentMode: "CASH"`, cash is collected on the spot, `paidAmount` increases by due amount, `dueAmount` becomes `0`, and `paymentStatus` is set to `"CASH_COLLECTED"`.
- If `dueAmount > 0`, `paymentStatus` is set to `"PARTIALLY_PAID"` (or `"PENDING"`).
- **FCM Push Notification**:
  - Automatically dispatches an FCM push notification payload to the customer's active devices (iOS / Android).
  - Title: `"Service Completed - Payment Due: ₹200.00"`
  - Body: `"Your vehicle service (BK...) is completed. Extra amount ₹200.00 was added. Total remaining due: ₹200.00. Please complete the payment."`

### 7. Record Payment (`POST /api/service-partners/bookings/:bookingId/payment`)
Used when customer pays due balance via Cash or Online:
Request Body:
```json
{
  "amount": 200,
  "paymentMode": "ONLINE",
  "transactionReference": "TXN_ONLINE_123456"
}
```
*Note: If `paymentMode: "ONLINE"`, the payment is instantly credited to the partner's wallet with the tag `"EXTRA_CHARGE_EARNING"` or `"SERVICE_EARNING"`!*

---

## Service Partner Wallet & Midnight Settlement

### 1. Fetch Wallet Summary (`GET /api/service-partners/wallet`)
Returns available balance, total earned, total settled, registered bank details, and next settlement schedule.

Response:
```json
{
  "status": 200,
  "message": "Wallet details fetched successfully",
  "data": {
    "walletId": 4,
    "balance": 1500.00,
    "totalEarned": 5000.00,
    "totalSettled": 3500.00,
    "bankDetails": {
      "isBankDetailsAdded": true,
      "bankDetailId": "2",
      "accountHolderName": "Ayush Bansal",
      "bankName": "HDFC Bank",
      "ifscCode": "HDFC0001234",
      "accountNumberMasked": "********9012",
      "isVerified": false
    },
    "lastSettlement": {
      "settlementId": "1",
      "amount": 3500.00,
      "status": "SUCCESS",
      "settledAt": "2026-10-06T18:30:00.000Z"
    },
    "nextSettlementSchedule": "Every day at 12:00 AM (Midnight)"
  }
}
```

### 2. Wallet Transaction History (`GET /api/service-partners/wallet/transactions`)
Query Parameters:
- `tag` (optional): Filter by tag (`SERVICE_EARNING`, `EXTRA_CHARGE_EARNING`, `PLATFORM_COMMISSION`, `BANK_SETTLEMENT`)
- `type` (optional): `CREDIT` or `DEBIT`
- `page` (number, default: 1)
- `limit` (number, default: 20)

Response:
```json
{
  "status": 200,
  "message": "Wallet transactions fetched successfully",
  "data": {
    "transactions": [
      {
        "transactionId": 1,
        "walletId": "4",
        "serviceCenterId": "4",
        "bookingId": "6",
        "bookingNumber": "BK2026100721OC42",
        "transactionType": "CREDIT",
        "amount": 150,
        "openingBalance": 0,
        "closingBalance": 150,
        "tag": "EXTRA_CHARGE_EARNING",
        "description": "Payment received for booking BK2026100721OC42",
        "createdAt": "2026-10-07T04:42:16.596Z"
      }
    ],
    "availableTags": [
      "SERVICE_EARNING",
      "EXTRA_CHARGE_EARNING",
      "PLATFORM_COMMISSION",
      "BANK_SETTLEMENT"
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "totalPages": 1
    }
  }
}
```

### 3. Midnight Auto-Settlement Cron
- Runs automatically every night at **12:00 AM (Midnight)**.
- Scans all service centres with a wallet balance `> 0`.
- If bank details are registered, automatically debits the wallet balance, logs a `BANK_SETTLEMENT` transaction, and creates a settlement record with status `SUCCESS`.
- If bank details are not yet added, settlement is safely held in the wallet until bank registration is completed.
- Manual trigger / verification endpoint: `POST /api/service-partners/wallet/settle-now`.
