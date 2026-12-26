# MyCash

Welcome to MyCash, a C++ console application that simulates a basic digital wallet system. MyCash allows users to register, log in, manage their accounts, send money, cash in/out, pay bills, and check transaction history.

## Features

- **User Registration**: New users can register by providing a mobile number, name, and a 5-digit PIN.
- **Login**: Registered users can log in using their mobile number and PIN.
- **Send Money**: Users can transfer money to other registered users.
- **Cash-In**: Users can add money to their accounts.
- **Cash-Out**: Users can withdraw money from their accounts.
- **Pay Bills**: Users can pay various types of bills including gas, electricity, water, and internet.
- **Check Balance**: Users can check their current account balance.
- **Transaction History**: Users can view their transaction history.

## How to Use

1. **Register**: Start by registering as a new user by selecting the "Register" option from the main menu.
2. **Login**: After registering, log in using your mobile number and PIN.
3. **Explore Features**: Once logged in, you can access all available features like sending money, checking your balance, and more.
4. **Logout**: Log out when you're done using the application.

## Code Structure

- **`member` class**: Contains private and public members that handle user data and operations.
- **Functions**:
  - `login()`: Handles user login.
  - `Register()`: Handles new user registration.
  - `updateme()`: Allows users to update their information.
  - `removeme()`: Deletes a user's account.
  - `sendmoney()`: Facilitates money transfer between accounts.
  - `cashin()`: Adds money to the user's account.
  - `cashout()`: Allows users to withdraw money from their account.
  - `paybill()`: Allows users to pay various utility bills.
  - `checkbalance()`: Displays the user's account balance.
  - `history()`: Displays the user's transaction history.

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

This project is licensed under the MIT License.

