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

`PUT /service-partners/services` saves offered services along with delivery types (`subServiceIds`), supported vehicle types (`vehicleTypes`: `BIKE`, `CAR`), and tyre types for puncture (`tyreTypes`: `TUBELESS`, `TUBE`). Existing services are preserved without deletion.

Single service configuration (e.g. from the Service Offer screen):
```json
{
  "serviceCenterId": 10,
  "serviceId": 6,
  "subServiceIds": [14, 16, 18],
  "vehicleTypes": ["BIKE", "CAR"],
  "tyreTypes": ["TUBELESS", "TUBE"]
}
```

Or batch service configuration:
```json
{
  "serviceCenterId": 10,
  "services": [
    {
      "serviceId": 6,
      "subServiceIds": [14, 16, 18],
      "vehicleTypes": ["BIKE", "CAR"],
      "tyreTypes": ["TUBELESS", "TUBE"]
    }
  ]
}
```

## Partner service pricing

```http
GET /service-partners/pricing/catalog?serviceCenterId=10&serviceId=2&vehicleCategory=BIKE
GET /service-partners/pricing?serviceCenterId=10&serviceId=2&vehicleCategory=BIKE
PUT /service-partners/pricing
```

The catalog returns service options (only for Bike/Car Service), plus every
enabled brand and model. The pricing GET returns saved configurations with each
model's effective price. A price update applies `defaultPrice` to every listed
model; include `overridePrice` on a model only when it differs. `pickNDropCharge`
and `homeServiceCharge` are additional charges, not replacements for the service
price.

```json
{
  "serviceCenterId": 10,
  "serviceId": 2,
  "serviceOptionId": 7,
  "vehicleCategory": "BIKE",
  "defaultPrice": 200,
  "pickNDropCharge": 200,
  "homeServiceCharge": 500,
  "models": [
    { "modelId": 12 },
    { "modelId": 13, "overridePrice": 250 }
  ]
}
```

For `PUNCTURE`, omit `serviceOptionId`, send `vehicleCategory` as `BIKE` or
`CAR`, and set `tyreType` to `TUBELESS` or `WITH_TUBE`; save one price record
for each tyre type. For `RUNNING_REPAIR`, omit both `serviceOptionId` and
`tyreType`; its selected delivery modes should be PickNDrop and/or Home Service.

### Complete pricing requests

The two GET APIs do not use a request body. Use these query parameters:

```http
GET /service-partners/pricing/catalog?serviceCenterId=10&serviceId=2&vehicleCategory=BIKE
GET /service-partners/pricing?serviceCenterId=10&serviceId=2&vehicleCategory=BIKE
```

`PUT /service-partners/pricing` — Bike/Car Service. `serviceOptionId` is taken
from the catalog response. The `models` array is the complete selected set for
that option/category; an omitted `overridePrice` uses `defaultPrice`.

```json
{
  "serviceCenterId": 10,
  "serviceId": 2,
  "serviceOptionId": 7,
  "vehicleCategory": "BIKE",
  "defaultPrice": 200,
  "pickNDropCharge": 200,
  "homeServiceCharge": 500,
  "models": [
    { "modelId": 12 },
    { "modelId": 13 },
    { "modelId": 14, "overridePrice": 250 }
  ]
}
```

`PUT /service-partners/pricing` — Puncture. Create one record for each tyre
type. There is no `serviceOptionId` for Puncture.

```json
{
  "serviceCenterId": 10,
  "serviceId": 6,
  "vehicleCategory": "BIKE",
  "tyreType": "TUBELESS",
  "defaultPrice": 100,
  "pickNDropCharge": 100,
  "homeServiceCharge": 150,
  "models": []
}
```

`PUT /service-partners/pricing` — Running Repair. There is no
`serviceOptionId` or `tyreType`.

```json
{
  "serviceCenterId": 10,
  "serviceId": 5,
  "vehicleCategory": "CAR",
  "defaultPrice": 499,
  "pickNDropCharge": 200,
  "homeServiceCharge": 500,
  "models": []
}
```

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
      "isSupported": true,
      "isSelected": true,
      "isProvided": true
    },
    {
      "companyId": 2,
      "companyName": "Honda",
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
      "serviceDescription": "Regular maintenance and repair for bikes",
      "vehicleCategory": "BIKE",
      "isEnabled": true,
      "isGloballyEnabled": true,
      "status": "Active",
      "submittedAt": "2026-09-23T03:59:48.432Z",
      "submittedOn": "23 Sep 2026, 09:29 AM",
      "serviceTypeSummary": "Home Service, PickNDrop, Walk In Service",
      "vehicleTypeSummary": "Bike",
      "tyreTypeSummary": "",
      "selectedSubServices": [
        "Home Service",
        "PickNDrop",
        "Walk In Service"
      ],
      "subServices": [
        {
          "subServiceId": 6,
          "subServiceCode": "HOME_SERVICE",
          "subServiceName": "Home Service",
          "subServiceDescription": "Technician provides the service at the customer location",
          "isEnabled": true,
          "isSelected": true
        },
        {
          "subServiceId": 5,
          "subServiceCode": "PICK_N_DROP",
          "subServiceName": "PickNDrop",
          "subServiceDescription": "Vehicle pickup from and drop-off at the customer location",
          "isEnabled": true,
          "isSelected": true
        },
        {
          "subServiceId": 4,
          "subServiceCode": "WALK_IN",
          "subServiceName": "Walk In Service",
          "subServiceDescription": "Customer brings the vehicle to the service centre",
          "isEnabled": true,
          "isSelected": true
        }
      ],
      "selectedVehicleTypes": [
        "Bike"
      ],
      "vehicleTypes": [
        "BIKE"
      ],
      "selectedTyreTypes": [],
      "tyreTypes": [],
      "vehicleSupports": [
        {
          "vehicleCategory": "BIKE",
          "tyreTypes": [],
          "companies": [
            {
              "companyId": 4,
              "companyName": "Bajaj"
            }
          ]
        }
      ],
      "companies": [
        {
          "companyId": 4,
          "companyName": "Bajaj",
          "vehicleCategory": "BIKE"
        }
      ],
      "serviceOptions": [
        {
          "serviceOptionId": 10,
          "serviceOptionCode": "GENERAL_SERVICE",
          "serviceOptionName": "General Service",
          "serviceOptionDescription": "Standard scheduled bike service",
          "isEnabled": true
        }
      ]
    }
  ]
}
```
