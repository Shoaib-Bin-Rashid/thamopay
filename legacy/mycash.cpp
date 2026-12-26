#include<bits/stdc++.h>
#include<conio.h>
using namespace std;

class member{
    private:
        string mobile_no[10],num_check;
        string name[10];
        int id,t;
        float balance[10]={0};
        char pin[10][6],repin[10][6],pin_check[10][6];
        static int n;
        struct transaction{
        string description;
        float amount,balance;
        };
        struct transaction t1[10][10];
    public:
        member(){
        cout<<"Welcome to MyCash!"<<endl;
        }
        void login();
        void Register();
        void updateme();
        void removeme();
        void sendmoney();
        void cashin();
        void cashout();
        void paybill();
        void checkbalance();
        void history();
        void verifyOTP(int& OtpTime,int x);
};

int member::n=0;

void member::login(){
    int cp,s,check=0;
    if(n>0){
    cout<<"Enter Mobile No. (11-digit):";
    do {
        cin>>num_check;
        for(int i=0; i<n; i++){
            if(num_check==mobile_no[i]){
                id=i;
                check=1;
            }
        }
        if(check==1){
        cout<<"Enter pin: ";
        do {
            int i=0;
            while(i<5){   
            char ch = getch();
                if(isdigit(ch)){
                    cout<<"*";
                    pin_check[id][i++]=ch;
                }
            }
            pin_check[id][5]='\0';
            cp=strcmp(pin_check[id],pin[id]);
            if (cp==0) {
            cout<<endl<<"Login is Successful"<<endl<<endl;
            system("pause");
            system("cls");
            do {
            cout<<"********** MyCash Menu ********"<<endl;
            cout<<endl<<"1. Update Me"<<endl;
            cout<<"2. Remove Me"<<endl;
            cout<<"3. Send Money"<<endl;
            cout<<"4. Cash-in"<<endl;
            cout<<"5. Cash-out"<<endl;
            cout<<"6. Pay Bill"<<endl;
            cout<<"7. Check Balance"<<endl;
            cout<<"8. History"<<endl;
            cout<<"9. Logout"<<endl;
            cout<<"Enter Your Option (1-9):";
            cin>>s;
            switch (s) {
                case 1: updateme();
                break;
                case 2: removeme();
                break;
                case 3: sendmoney();
                break;
                case 4: cashin();
                break;
                case 5: cashout();
                break;
                case 6: paybill();
                break;
                case 7: checkbalance();
                break;
                case 8: history();
                break;
                case 9: cout<<"Succesfully Logged Out"<<endl<<"Press any key to Get Back to MyCash Login Menu...";
                        getch();
                break;
                default: cout<<"invalid option";
            }
            }while (s!=9&&s!=2);
            } else {
            cout<<endl<<"INCORRECT PIN.\nEnter your pin again : ";
            }
        }while (cp!=0);
        } else {
        cout<<"Member Dose Not Exist.\nRe-enter your number : ";
        }
        if(s==9||s==2)break;
    }while (check!=1);
    } else {
        cout<<"Member Dose Not Exist.Register First"<<endl;
        system("pause");
    }
    t=0;
}

void member::verifyOTP(int& OtpTime,int x) {
    time_t startTime, currTime;
    int elapsedTime = 0;
    const int OTP_EXPIRY_TIME = 60;
    startTime = time(nullptr);
        
        cout << "OTP did not match or has expired. Please try again." << endl;
        do {
        currTime = time(nullptr);
        elapsedTime = difftime(currTime, startTime); 

        if (elapsedTime >= OTP_EXPIRY_TIME) {
            cout << "OTP has expired. Please request a new OTP." << endl;
            OtpTime = -1;
            break;
        }

        cout << "Enter OTP (" << OTP_EXPIRY_TIME - elapsedTime << " seconds remaining): ";
        cin >> OtpTime;
        if(OtpTime==x) {
            cout<<"Registration is Successful"<<endl;
        system("pause");
        break;
        }

        } while (elapsedTime < OTP_EXPIRY_TIME);
    }


void member::Register(){
    int prev=0,i=0;
    cout<<"Enter Mobile No. (11-digit): ";
    cin>>mobile_no[n];
    for(int i=0; i<n; i++){
        if(mobile_no[i]==mobile_no[n]){
            cout<<"Member already exists"<<endl;
            cout<<"Press Any key to Get Back to MyCash Login Menu..."<<endl;
            getch();
            prev=1;
        }
    } 
    if(prev==0){
    cout<<"Enter Name: ";
    cin>>name[n];
    do {
        cout<<"Enter pin (5-digit): ";
        while (i<5) {
        char ch1=getch();
                if (isdigit(ch1)) {
                cout<<"*";
                pin[n][i++]=ch1;
            }
    }
    pin[n][5]='\0';
    i=0;
    cout<<endl<<"Reconfirm pin: ";
    while (i<5) {
        char ch2=getch();
            if (isdigit(ch2)) {
                cout<<"*";
                repin[n][i++]=ch2;
            }
    }
    repin[n][5]='\0';
    if(strcmp(pin[n],repin[n])!=0){
    cout<<endl<<"Pin did not match\nPlease try again..."<<endl;
    i=0;
    }
    }while(strcmp(pin[n],repin[n])!=0);
    cout << endl << "Press Enter To Get OTP";
    getch();
    
        int x,otp;
        srand(time(0));
        x=1000+rand()%9000;
        cout<<endl<<"Your MyCash OTP is :"<<x<<endl;
        do {
        cout<<"Enter otp :";
        cin>>otp;
        if(otp==x){
        cout<<"Registration is Successful"<<endl;
        system("pause");
        } else {
        verifyOTP(otp,x);
        }
        }while (otp!=x);
        n++;
    }
}

void member::updateme(){
    int i=0,p=1;
        cout<<"Old name : "<<name[id]<<endl;
        cout<<"Enter new name : ";
        cin>>name[id];
        cout<<"Enter old pin : ";
        do {
                while(i<5){   
                char ch = getch();
                    if(isdigit(ch)){
                    cout<<"*";
                    pin_check[id][i++]=ch;
                    }
                }
                pin_check[id][5]='\0';
                i=0;
                cout<<endl;
                p=strcmp(pin_check[id],pin[id]);
            if (p==0) {
                do {
                cout<<"Enter new pin (5-digit): ";
                while (i<5) {
                char ch1=getch();
                    if (isdigit(ch1)) {
                    cout<<"*";
                    pin[id][i++]=ch1;
                }
                }
                pin[id][5]='\0';
                i=0;
                cout<<endl<<"Reconfirm pin: ";
                while (i<5) {
                char ch2=getch();
                if (isdigit(ch2)) {
                    cout<<"*";
                    repin[id][i++]=ch2;
                }
                }
                repin[id][5]='\0';
                if(strcmp(pin[id],repin[id])!=0){
                cout<<endl<<"Pin did not match\nPlease try again..."<<endl;
                i=0;
                }
                }while(strcmp(pin[id],repin[id])!=0);
                int x,otp;
                srand(time(0));
                x=1000+rand()%9000;
                cout<<endl<<"Your MyCash OTP is :"<<x<<endl;
                do {
                cout<<"Enter otp :";
                cin>>otp;
                if(otp==x){
                cout<<"Account Succesfully Updated"<<endl;
                system("pause");
                } else {
                cout<<"Otp did not match.\nTry Again..."<<endl;
                }
                }while (otp!=x);
            } else {
            cout<<"INCORRECT PIN.\nEnter Your Pin Again : ";
            }
        }while (p!=0);
}

void member::removeme(){
    int x,otp;
        srand(time(0));
        x=1000+rand()%9000;
        cout<<endl<<"Your MyCash OTP is :"<<x<<endl;
        do {
        cout<<"Enter otp :";
        cin>>otp;
        if(otp==x){
        cout<<"Account Succesfully Removed"<<endl;
        cout<<"Press Any key to Get Back to MyCash Login Menu..."<<endl;
        getch();
        } else {
        cout<<"Otp did not match.\nTry Again..."<<endl;
        }
        }while (otp!=x);
   mobile_no[id]=" ";
   name[id]=" ";
   pin[id][0]='\0';
   n--;
} 

void member::sendmoney(){
    int to,check=0;
    float amount;
    cout<<"Enter Destination no. (11-digit): ";
    do{ 
    cin>>num_check;
    for(int i=0; i<n;i++){
        if(num_check!=mobile_no[id]){
        if(mobile_no[i]==num_check){
            to=i;
            check=1;
        }  
        } else {
            check=1;
            cout<<"Can't Send money to own account"<<endl;
        }
        }
        if(check==1){
        if(balance[id]>0){
        do{    
        cout<<"Enter Amount : ";
        cin>>amount;
        if(amount>balance[id]){
            cout<<"Insufficient Balance"<<endl;
        } else{
        cout<<"Sending "<<amount<<"$ to "<<name[to]<<". Account No : "<<mobile_no[to]<<endl;
        cout<<"Are you sure(Y/N)? : ";
        char tc;
        cin>>tc;
        if(tc=='Y' || tc=='y'){
            int x,otp;
            srand(time(0));
            x=1000+rand()%9000;
            cout<<"Your MyCash OTP is :"<<x<<endl;
            do {
                cout<<"Enter otp :";
                cin>>otp;
                if(otp==x){
                    balance[id]-=amount;
                    balance[to]+=amount;
                    t1[id][t].description = "Send Money";
                    t1[id][t].amount = amount;
                    t1[id][t].balance = balance[id];
                    t++;
                    cout<<"Send Money Succesful"<<endl;
                    cout<<"New Balance :"<<balance[id]<<"$"<<endl;
                    cout<<"Press Any key to Get Back To Main Menu...";
                    getch();
                } else {
                cout<<"Otp did not match.\nTry Again..."<<endl;
                }
                }while (otp!=x);
        } else cout << "Send Money Cancelled"<<endl;
        }
        } while(amount>balance[id]);
        } else {
            cout<<"You Don't have Any money In Your Account"<<endl; 
        }
    } else {
        cout<<"Destination Mobile no. is invalid"<<endl<<"Enter a valid Number : "<<endl;
    }
    } while(check!=1);
}

void member::cashin(){
    float amount;
    cout<<"Enter Amount : ";
    cin>>amount;
    cout<<"Cash in Amount : "<<amount<<"$"<<endl;
    cout<<"Are you sure(Y/N)? : ";
        char tc;
        cin>>tc;
        if(tc=='Y' || tc=='y'){
            balance[id]+=amount;
             t1[id][t].description = "Cash-in";
                    t1[id][t].amount = amount;
                    t1[id][t].balance = balance[id];
                    t++;
            cout<<"Cash-in is Succesful"<<endl;
            cout<<"New Balance :"<<balance[id]<<"$"<<endl; 
        } else cout << "Cash-in is Cancelled"<<endl;
}

void member::cashout(){
    float amount;
    do{    
        cout<<"Enter Amount : ";
        cin>>amount;
        if(amount>balance[id]){
            cout<<"Insufficient Balance"<<endl;
        } else{
        cout<<"Cash-out Amount: "<<amount<<"$"<<endl;
        cout<<"Are you sure(Y/N)? : ";
        char tc;
        cin>>tc;
        if(tc=='Y' || tc=='y'){
            int x,otp;
            srand(time(0));
            x=1000+rand()%9000;
            cout<<"Your MyCash OTP is :"<<x<<endl;
            do {
                cout<<"Enter otp :";
                cin>>otp;
                if(otp==x){
                    balance[id]-=amount;
                    t1[id][t].description = "Cash-out";
                    t1[id][t].amount = amount;
                    t1[id][t].balance = balance[id];
                    t++;
                    cout<<"Cash-out Is Succesful"<<endl;
                    cout<<"New Balance :"<<balance[id]<<"$"<<endl;
                    cout<<"Press Any key to Get Back To Main Menu..."<<endl;
                    getch();
                } else {
                cout<<"Otp did not match.\nTry Again..."<<endl;
                }
                }while (otp!=x);
        } else cout << "Cash-out Cancelled"<<endl;
        }
        } while(amount>balance[id]);
}

void member::paybill(){
    int choice;
    float amount;
    cout<<endl<<"Enter Bill Type : "<<endl;
    cout<<"1.Gas Bill"<<endl;
    cout<<"2.Electricity Bill"<<endl;
    cout<<"3.Water Bill"<<endl;
    cout<<"4.Internet Bill"<<endl;
    cout<<"Enter Option :";
    cin>>choice;
    switch (choice)    {
        case 1: cout<<"Your Gas Bill Is: 1080$"<<endl;
                amount = 1080;
                t1[id][t].description = "Gas Bill";
                break;
        case 2: cout<<"Your Electricity Bill Is: 750$"<<endl;
                amount = 750;
                t1[id][t].description = "Electricity Bill";
                break;
        case 3: cout<<"Your Water Bill Is: 300$"<<endl;
                amount = 300;
                t1[id][t].description = "Water Bill";
                break;
        case 4: cout<<"Your Internet Bill Is: 1000$"<<endl;
                amount = 1000;
                t1[id][t].description = "Internet Bill";
                break;
        default:cout<<"Wrong Option Entered"<<endl;
        break;
    }
    cout<<"Want To Pay?(Y/N)? : ";
        char tc;
        cin>>tc;
        if(tc=='Y' || tc=='y'){
            if(amount<=balance[id]){
            int x,otp;
            srand(time(0));
            x=1000+rand()%9000;
            cout<<"Your MyCash OTP is :"<<x<<endl;
            do {
                cout<<"Enter otp :";
                cin>>otp;
                if(otp==x){
                    balance[id]-=amount;
                    t1[id][t].amount = amount;
                    t1[id][t].balance = balance[id];
                    t++;
                    cout<<"Bill Payment is Succesful"<<endl;                            
                    cout<<"New Balance :"<<balance[id]<<"$"<<endl;
                    cout<<"Press Any key to Get Back To Main Menu..."<<endl;
                    getch();
                } else {
                cout<<"Otp did not match.\nTry Again..."<<endl;
                }
                }while (otp!=x);
            } else {
                cout<<"Insufficient Balance"<<endl;
            }
        } else cout << "Bill Payment is Cancelled"<<endl;
}

void member::checkbalance(){
    cout<<"Balance : "<<balance[id]<<"$"<<endl;
}
void member::history(){
    cout<<setw(10)<<left<<"Tran id"
    <<setw(15)<<left<<"Description"
    <<setw(10)<<left<<"Amount"
    <<setw(10)<<left<<"Balance"<<endl;
        for(int i=0;i<t;i++){
        cout << setw(10) << left << i + 101
             << setw(15) << left << t1[0][i].description
             << setw(10) << left << t1[0][i].amount
             << setw(10) << left << t1[0][i].balance << endl;   
}
}
int main(){ 
    system("cls");
    int m;
    member members;
    do {
        system("cls");
        cout<<"*** MyCash Login ***"<<endl<<endl;
        cout<<"1. Login"<<endl;
        cout<<"2. Register"<<endl;
        cout<<"3. Exit"<<endl;
        cout<<"Enter Your Option: ";
        cin>>m;
        switch(m){
            case 1:members.login();
            break;
            case 2:members.Register();
            break;
            case 3: 
            cout<<"Thank you for working with us"<<endl;
            break;
            default: cout<<"Invalid option"<<endl;
    }
    }while (m!=3);

    return 0;
}
